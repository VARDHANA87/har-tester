// Build an editable, replayable test scenario from the calls found in a HAR.
"use strict";

const { readCalls, isRouteCall } = require("./har");
const { diffDoc } = require("./diff");
const { isNewDoc, newDocBody, returnedName, extractLiveDocs } = require("./doc-steps");
const { linkedFieldVars, templatize, liftValueVars } = require("./vars");

const slug = (doctype) => doctype.toLowerCase().replace(/[\s_]+/g, "-");
const varName = (doctype) => doctype.toLowerCase().replace(/\W+/g, "_");

// "List/WO Job Card/List" -> /app/wo-job-card ; "Form/WO Job Card/X" -> /app/wo-job-card/X
function routeToPath(route) {
	const parts = route.split("/");
	const [view, doctype, rest] = parts;
	if (view === "Form" && doctype) {
		const name = parts.slice(2).join("/");
		return `/app/${slug(doctype)}/${/^new-/.test(name) ? "new" : name}`;
	}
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
	const createdBy = {}; // var -> step number that creates the document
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
		if (call.cmd === "frappe.desk.form.save.savedocs" && isNewDoc(call.params.doc)) {
			const doc = call.params.doc;
			const step = {
				type: "save",
				new: true,
				doctype: doc.doctype,
				action: call.params.action || "Save",
				doc: newDocBody(doc),
				expect: expectFor(call),
			};
			const saved = firstDoc(call.body);
			if (saved) {
				step.expect.docstatus = saved.docstatus;
				step.assign = docVar(saved.doctype, saved.name);
				createdBy[step.assign] = steps.length + 1;
				remember(saved);
			}
			steps.push(step);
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
		const { live, rest } = extractLiveDocs(call.params, docs);
		const step = {
			type: "call",
			http: call.httpMethod,
			path: call.path,
			params: rest,
			expect: expectFor(call),
		};
		if (Object.keys(live).length) step.live_docs = live;
		if (call.json) step.json = true;
		// frappe.client.insert / save / submit return the document: track it, and capture
		// the name of anything the call created.
		const returned = returnedName(call.body);
		if (returned && returned.doctype) {
			const key = `${returned.doctype}::${returned.name}`;
			const sentNew = Object.values(call.params).some(
				(v) =>
					v &&
					typeof v === "object" &&
					v.doctype === returned.doctype &&
					(!v.name || isNewDoc(v))
			);
			if (sentNew && !docVars.has(key)) {
				step.assign = docVar(returned.doctype, returned.name);
				createdBy[step.assign] = steps.length + 1;
			}
			remember(returned);
		}
		steps.push(step);
	}

	// Replace recorded document names with variables so the scenario can target another record.
	for (const s of steps) {
		if (s.form) docVar(s.form.doctype, s.form.name);
		if (s.type === "save" && !s.new) docVar(s.doctype, s.name);
		for (const d of Object.values(s.live_docs || {})) docVar(d.doctype, d.name);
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
		var_created_by: createdBy,
		steps: templated,
	};
}

module.exports = { build, routeToPath };
