// Load a HAR file and normalise its entries into "calls" the scenario builder understands.
"use strict";

const fs = require("fs");

// Requests that are pure UI chatter: they never change data and say nothing about
// whether the feature under test works. Dropped unless --all is given.
const NOISE_METHODS = new Set([
	"frappe.desk.doctype.route_history.route_history.deferred_insert",
	"frappe.model.utils.user_settings.save",
	"frappe.desk.search.search_link",
	"frappe.client.validate_link",
	"frappe.desk.reportview.get_count",
	"frappe.desk.reportview.get",
	"frappe.desk.form.load.getdoctype",
	"frappe.desk.form.utils.get_next",
	"frappe.realtime.get_user_info",
]);

const STATIC_RE =
	/\/(assets|files|private\/files)\/|socket\.io\/|\.(js|css|png|jpe?g|svg|woff2?|ico|map)(\?|$)/i;

function loadHar(path) {
	let raw;
	try {
		// Strip a UTF-8 BOM, which some Windows tools add.
		raw = JSON.parse(fs.readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
	} catch (e) {
		throw new Error(
			`${path} is not a HAR file. In Chrome DevTools > Network, right-click the request ` +
				`list and choose "Save all as HAR with content".`
		);
	}
	if (!raw.log || !Array.isArray(raw.log.entries)) {
		throw new Error(`${path} is not a HAR file (missing log.entries)`);
	}
	return raw.log.entries;
}

// Turn a form value into structured data when it is JSON (Frappe sends dicts/lists that way).
function maybeJson(value) {
	if (typeof value !== "string") return value;
	const t = value.trim();
	if (!(t.startsWith("{") || t.startsWith("["))) return value;
	try {
		return JSON.parse(t);
	} catch (e) {
		return value;
	}
}

function decodeParams(entry) {
	const req = entry.request;
	const out = {};
	const url = new URL(req.url);
	for (const [k, v] of url.searchParams) {
		if (k === "_") continue; // jQuery cache buster
		out[k] = maybeJson(v);
	}
	const pd = req.postData;
	if (!pd) return out;
	const mime = (pd.mimeType || "").toLowerCase();
	if (mime.includes("application/x-www-form-urlencoded") && pd.text) {
		for (const [k, v] of new URLSearchParams(pd.text)) out[k] = maybeJson(v);
	} else if (pd.params && pd.params.length) {
		// Chrome keeps these URL-encoded; Firefox decodes them. Decoding twice is harmless
		// for the encoded case and we only decode when the value looks encoded.
		const dec = (s) =>
			/%[0-9A-F]{2}/i.test(s) ? decodeURIComponent(s.replace(/\+/g, " ")) : s;
		for (const p of pd.params) out[dec(p.name)] = maybeJson(dec(p.value || ""));
	} else if (mime.includes("json") && pd.text) {
		Object.assign(out, maybeJson(pd.text));
	}
	return out;
}

function parseBody(entry) {
	const c = entry.response && entry.response.content;
	if (!c || !c.text) return null;
	let text = c.text;
	if (c.encoding === "base64") text = Buffer.from(text, "base64").toString("utf8");
	try {
		return JSON.parse(text);
	} catch (e) {
		return null;
	}
}

// Frappe wraps server-side messages as a JSON string of JSON strings.
function serverMessages(body) {
	if (!body || !body._server_messages) return [];
	try {
		return JSON.parse(body._server_messages).map((m) => {
			const msg = maybeJson(m);
			return typeof msg === "object" ? String(msg.message || "") : String(msg);
		});
	} catch (e) {
		return [];
	}
}

function toCall(entry, index) {
	const url = new URL(entry.request.url);
	const m = url.pathname.match(/^\/api\/method\/([\w.]+)/);
	const res = url.pathname.match(/^\/api\/resource\/([^/]+)(?:\/(.+))?/);
	const body = parseBody(entry);
	return {
		index,
		time: entry.startedDateTime,
		origin: url.origin,
		httpMethod: entry.request.method,
		path: url.pathname,
		kind: m ? "method" : res ? "resource" : "other",
		cmd: m ? m[1] : null,
		params: decodeParams(entry),
		status: entry.response.status,
		body,
		excType: body && body.exc_type ? body.exc_type : null,
		json: /json/i.test((entry.request.postData && entry.request.postData.mimeType) || ""),
		messages: serverMessages(body),
	};
}

// Returns every API call in the HAR, in order, with static assets and websockets removed.
function readCalls(path, { all = false } = {}) {
	const calls = [];
	loadHar(path).forEach((entry, i) => {
		const url = entry.request.url;
		if (STATIC_RE.test(url)) return;
		if (!/\/api\/(method|resource)\//.test(url)) return;
		const call = toCall(entry, i);
		call.noise = NOISE_METHODS.has(call.cmd);
		if (!all && call.noise && !isRouteCall(call)) return;
		calls.push(call);
	});
	return calls;
}

// route_history calls are noise for replay but tell us which pages the user visited.
function isRouteCall(call) {
	return call.cmd === "frappe.desk.doctype.route_history.route_history.deferred_insert";
}

module.exports = {
	readCalls,
	decodeParams,
	maybeJson,
	serverMessages,
	isRouteCall,
	NOISE_METHODS,
};
