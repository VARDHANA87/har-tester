// Helpers that run Frappe API calls *inside the logged-in browser page*, so every request
// carries the real session cookie and CSRF token, exactly like the desk UI does.
"use strict";

const { applyDiff } = require("./diff");

async function frappeFetch(page, { http, path, params, json }) {
	return page.evaluate(
		async ({ http, path, params, json }) => {
			const enc = new URLSearchParams();
			for (const [k, v] of Object.entries(params || {})) {
				enc.append(k, typeof v === "string" ? v : JSON.stringify(v));
			}
			const headers = {
				Accept: "application/json",
				"X-Requested-With": "XMLHttpRequest",
				"X-Frappe-CSRF-Token": (window.frappe && window.frappe.csrf_token) || "",
			};
			let url = path;
			const opts = { method: http, headers, credentials: "same-origin" };
			if (http === "GET") {
				const qs = enc.toString();
				if (qs) url += (url.includes("?") ? "&" : "?") + qs;
			} else if (json) {
				headers["Content-Type"] = "application/json";
				opts.body = JSON.stringify(params || {});
			} else {
				headers["Content-Type"] = "application/x-www-form-urlencoded; charset=UTF-8";
				opts.body = enc.toString();
			}
			const r = await fetch(url, opts);
			const text = await r.text();
			let body = null;
			try {
				body = JSON.parse(text);
			} catch (e) {
				body = { _raw: text.slice(0, 2000) };
			}
			return { status: r.status, body };
		},
		{ http, path, params, json: !!json }
	);
}

async function getDoc(page, doctype, name) {
	const res = await frappeFetch(page, {
		http: "GET",
		path: "/api/method/frappe.desk.form.load.getdoc",
		params: { doctype, name },
	});
	const doc = res.body && res.body.docs && res.body.docs[0];
	if (res.status !== 200 || !doc) {
		throw new Error(`could not load ${doctype} ${name} (HTTP ${res.status})`);
	}
	return doc;
}

// Load the live document, apply the recorded field changes, and save/submit it.
async function saveDoc(page, step) {
	const doc = step.new
		? asNewDoc(step.doc)
		: applyDiff(await getDoc(page, step.doctype, step.name), step);
	return frappeFetch(page, {
		http: "POST",
		path: "/api/method/frappe.desk.form.save.savedocs",
		params: { doc: JSON.stringify(doc), action: step.action },
	});
}

// Shape a stored new document the way the desk sends an unsaved form.
function asNewDoc(body) {
	const tmp = (dt) =>
		`new-${dt.toLowerCase().replace(/[\s_]+/g, "-")}-${Math.random()
			.toString(36)
			.slice(2, 10)}`;
	const doc = { ...body, name: tmp(body.doctype), docstatus: 0, __islocal: 1, __unsaved: 1 };
	for (const [field, rows] of Object.entries(doc)) {
		if (!Array.isArray(rows)) continue;
		doc[field] = rows.map((row, i) =>
			row && typeof row === "object" && row.doctype
				? {
						...row,
						name: tmp(row.doctype),
						parent: doc.name,
						parentfield: field,
						parenttype: doc.doctype,
						idx: i + 1,
						__islocal: 1,
						__unsaved: 1,
				  }
				: row
		);
	}
	return doc;
}

// Run a recorded call, rebuilding any document parameters from the live copy first.
async function callStep(page, step) {
	const params = { ...step.params };
	for (const [key, d] of Object.entries(step.live_docs || {})) {
		params[key] = applyDiff(await getDoc(page, d.doctype, d.name), d);
	}
	return frappeFetch(page, { ...step, params });
}

// The site's own clock/timezone, in Frappe's "YYYY-MM-DD HH:mm:ss" format.
async function siteNow(page) {
	return page.evaluate(() => {
		if (window.frappe && frappe.datetime && frappe.datetime.now_datetime) {
			return frappe.datetime.now_datetime();
		}
		const d = new Date();
		const p = (n) => String(n).padStart(2, "0");
		return (
			`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
			`${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
		);
	});
}

// Resolve {{var}}, {{var.field}} and {{now}} placeholders anywhere inside `value`.
async function resolve(page, value, ctx) {
	if (Array.isArray(value)) {
		const out = [];
		for (const v of value) out.push(await resolve(page, v, ctx));
		return out;
	}
	if (value && typeof value === "object") {
		const out = {};
		for (const [k, v] of Object.entries(value)) out[k] = await resolve(page, v, ctx);
		return out;
	}
	if (typeof value !== "string" || !value.includes("{{")) return value;
	// A value that is only a placeholder keeps the variable's type (numbers stay numbers).
	const whole = value.match(/^\{\{\s*([\w.]+)\s*\}\}$/);
	if (whole) return lookup(page, whole[1], ctx);
	const re = /\{\{\s*([\w.]+)\s*\}\}/g;
	let out = value;
	for (const [, expr] of [...value.matchAll(re)]) {
		out = out
			.split(new RegExp(`\\{\\{\\s*${expr.replace(".", "\\.")}\\s*\\}\\}`))
			.join(String(await lookup(page, expr, ctx)));
	}
	return out;
}

async function lookup(page, expr, ctx) {
	if (expr === "now") return siteNow(page);
	const [name, field] = expr.split(".");
	if (!(name in ctx.vars))
		throw new Error(`unknown variable {{${name}}} - pass --var ${name}=...`);
	if (!field) return ctx.vars[name];
	const doctype = ctx.varDoctypes[name];
	if (!doctype) throw new Error(`{{${expr}}}: don't know the doctype of ${name}`);
	const doc = await getDoc(page, doctype, ctx.vars[name]);
	if (doc[field] === undefined) throw new Error(`{{${expr}}}: ${doctype} has no field ${field}`);
	return doc[field];
}

module.exports = { frappeFetch, saveDoc, callStep, resolve };
