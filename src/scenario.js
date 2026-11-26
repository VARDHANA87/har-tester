// Build an editable, replayable test scenario from the calls found in a HAR.
"use strict";

const { readCalls, isRouteCall } = require("./har");
const { diffDoc } = require("./diff");

const DATETIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/;
const DAY_MS = 24 * 3600 * 1000;

const slug = (doctype) => doctype.toLowerCase().replace(/[\s_]+/g, "-");
const varName = (doctype) => doctype.toLowerCase().replace(/\W+/g, "_");

// "List/WO Job Card/List" -> /app/wo-job-card ; "Form/WO Job Card/X" -> /app/wo-job-card/X
function routeToPath(route) {
	const parts = route.split("/");
	const [view, doctype, rest] = parts;
	if (view === "Form" && doctype) return `/app/${slug(doctype)}/${parts.slice(2).join("/")}`;
	if (view === "List" && doctype) {
		return `/app/${slug(doctype)}${
			rest && rest !== "List" ? "/view/" + rest.toLowerCase() : ""
		}`;
	}
	if (view === "Workspaces") return `/app/${slug(doctype || "home")}`;
	return `/app/${parts.map(encodeURIComponent).join("/")}`;
}

function firstDoc(body) {
	return body && Array.isArray(body.docs) && body.docs[0] ? body.docs[0] : null;
}

function errorText(call) {
	const exc = call.body && call.body.exception;
	if (exc)
		return String(exc)
			.replace(/^[\w.]+:\s*/, "")
			.replace(/<[^>]+>/g, "")
			.trim();
	const msgs = call.messages.map((m) => m.replace(/<[^>]+>/g, "").trim()).filter(Boolean);
	return msgs.length ? msgs[msgs.length - 1] : null;
}

function expectFor(call) {
	const exp = { status: call.status };
	if (call.excType) {
		exp.exc_type = call.excType;
		const msg = errorText(call);
		if (msg) exp.message_contains = msg.slice(0, 120);
	}
	return exp;
}

function build(harPath, opts = {}) {
	const calls = readCalls(harPath, { all: opts.all });
	const docs = new Map(); // "Doctype::name" -> last server copy seen
	const vars = {}; // var -> recorded value
	const varDoctypes = {}; // var -> its doctype, used to resolve {{var.field}}
	const docVars = new Map(); // "Doctype::name" -> var
	const steps = [];
	const seenReads = new Set();
	const origin = calls.length ? calls[0].origin : null;
	const recordedAt = calls.length ? Date.parse(calls[0].time) : Date.now();

	const remember = (doc) => doc && docs.set(`${doc.doctype}::${doc.name}`, doc);
	const docVar = (doctype, name) => {
		const key = `${doctype}::${name}`;
		if (!docVars.has(key)) {
			let v = varName(doctype);
			for (let i = 2; vars[v] !== undefined; i++) v = `${varName(doctype)}_${i}`;
			vars[v] = name;
			varDoctypes[v] = doctype;
			docVars.set(key, v);
		}
		return docVars.get(key);
	};
	const goto = (path, extra = {}) => {
		const last = steps[steps.length - 1];
		if (last && last.type === "goto" && last.path === path) return;
		steps.push({ type: "goto", path, ...extra });
	};

	for (const call of calls) {
		if (isRouteCall(call)) {
			for (const r of [].concat(call.params.routes || []))
				if (r.route) goto(routeToPath(r.route));
			continue;
		}
		if (call.cmd === "frappe.desk.form.load.getdoc") {
			const { doctype, name } = call.params;
			remember(firstDoc(call.body));
			goto(`/app/${slug(doctype)}/${name}`, { form: { doctype, name } });
			continue;
		}
		if (call.cmd === "frappe.desk.form.save.savedocs") {
			const doc = call.params.doc;
			const prev = docs.get(`${doc.doctype}::${doc.name}`);
			const step = {
				type: "save",
				doctype: doc.doctype,
				name: doc.name,
				action: call.params.action || "Save",
				...diffDoc(doc, prev),
				expect: expectFor(call),
			};
			const saved = firstDoc(call.body);
			if (saved) {
				step.expect.docstatus = saved.docstatus;
				remember(saved);
			}
			steps.push(step);
			continue;
		}
		if (call.noise && !opts.all) continue;
		// Repeated identical lookups (the desk re-fetches on every refresh) add nothing.
		const sig = JSON.stringify([call.httpMethod, call.path, call.params, call.status]);
		if (call.httpMethod === "GET" && seenReads.has(sig)) continue;
		seenReads.add(sig);
		steps.push({
			type: "call",
			http: call.httpMethod,
			path: call.path,
			params: call.params,
			expect: expectFor(call),
		});
	}

	// Replace recorded document names with variables so the scenario can target another record.
	for (const s of steps) {
		if (s.form) docVar(s.form.doctype, s.form.name);
		if (s.type === "save") docVar(s.doctype, s.name);
	}
	const names = new Map([...docVars].map(([k, v]) => [k.split("::")[1], v]));
	const linkVars = linkedFieldVars(docs, docVars);
	const tpl = (value) => templatize(value, names, linkVars, recordedAt);
	const templated = steps.map((s) => tpl(s));
	liftValueVars(templated, vars);

	return {
		description: `Generated from ${require("path").basename(harPath)}`,
		base_url: origin,
		recorded_at: calls.length ? calls[0].time : null,
		vars,
		var_doctypes: varDoctypes,
		steps: templated,
	};
}

// Inputs a tester usually wants to change per run. Their recorded values become defaults in
// `vars` and the steps reference them as {{completed_qty}}.
const VALUE_VARS = ["completed_qty"];

function liftValueVars(steps, vars) {
	const walk = (node) => {
		if (!node || typeof node !== "object") return;
		for (const [k, v] of Object.entries(node)) {
			if (VALUE_VARS.includes(k) && (typeof v === "number" || typeof v === "string")) {
				if (typeof v === "string" && v.includes("{{")) continue;
				let name = k;
				for (let i = 2; vars[name] !== undefined && vars[name] !== v; i++)
					name = `${k}_${i}`;
				vars[name] = v;
				node[k] = `{{${name}}}`;
			} else {
				walk(v);
			}
		}
	};
	walk(steps);
}

// Values of the main documents (e.g. the job card's work_order) that other calls reuse.
// They become {{wo_job_card.work_order}} so they follow the document chosen at run time.
function linkedFieldVars(docs, docVars) {
	const out = new Map();
	for (const [key, v] of docVars) {
		const doc = docs.get(key);
		if (!doc) continue;
		for (const [field, value] of Object.entries(doc)) {
			if (field === "name" || typeof value !== "string") continue;
			if (value.length >= 6 && /\d/.test(value) && /[-/]/.test(value) && !out.has(value)) {
				out.set(value, `${v}.${field}`);
			}
		}
	}
	return out;
}

function templatize(value, names, linkVars, recordedAt) {
	if (Array.isArray(value)) return value.map((v) => templatize(v, names, linkVars, recordedAt));
	if (value && typeof value === "object") {
		const out = {};
		for (const [k, v] of Object.entries(value)) {
			out[k] = templatize(v, names, linkVars, recordedAt);
		}
		return out;
	}
	if (typeof value !== "string") return value;
	if (names.has(value)) return `{{${names.get(value)}}}`;
	if (linkVars.has(value)) return `{{${linkVars.get(value)}}}`;
	if (DATETIME_RE.test(value)) {
		const t = Date.parse(value.replace(" ", "T") + "Z");
		if (Math.abs(t - recordedAt) < DAY_MS) return "{{now}}";
	}
	let out = value;
	for (const [name, v] of names) out = out.split(name).join(`{{${v}}}`);
	return out;
}

module.exports = { build, routeToPath };
