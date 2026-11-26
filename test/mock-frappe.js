// A tiny stand-in for a Frappe site: login page, desk pages and the WO Job Card APIs that
// the fixture HAR exercises. It enforces the session cookie, CSRF token, `modified`
// timestamp check and the "Actual Workstation" submit validation, like the real server.
"use strict";

const http = require("http");
const { jobCardForm } = require("./mock-form");

const CSRF = "test-csrf-token";

function createSite({ requireWorkstation = true } = {}) {
	const docs = {
		"JC-LIVE-1": {
			doctype: "WO Job Card",
			name: "JC-LIVE-1",
			docstatus: 0,
			modified: "2026-11-01 10:00:00.000000",
			work_order: "MFG-WO-LIVE-1",
			bom_no: "BOM-LIVE-001",
			custom_actual_workstation_: null,
			time_logs: [],
		},
	};
	const log = [];
	let created = 0;
	let tick = 0;

	const send = (res, status, body, headers = {}) => {
		res.writeHead(status, { "Content-Type": "application/json", ...headers });
		res.end(JSON.stringify(body));
	};
	const fail = (res, exc_type, message) =>
		send(res, 417, {
			exc_type,
			exception: `frappe.exceptions.${exc_type}: ${message}`,
			_server_messages: JSON.stringify([JSON.stringify({ message })]),
		});

	function desk(path) {
		const jc = path.match(/^\/app\/wo-job-card\/([^/]+)$/);
		if (jc && jc[1] !== "new") {
			return `<!doctype html><html><body><script>
				window.frappe = { boot: {}, csrf_token: "${CSRF}",
					datetime: { now_datetime: () => "2026-11-30 09:15:00" } };</script>
				${jobCardForm(decodeURIComponent(jc[1]))}</body></html>`;
		}
		const m = path.match(/^\/app\/[\w-]+\/([^/]+)$/);
		const formScript =
			m && m[1] !== "new"
				? `fetch("/api/method/frappe.desk.form.load.getdoc?doctype=X&name=${m[1]}")
				.then(r => r.json()).then(b => { window.cur_frm = { doc: b.docs[0] }; });`
				: "";
		return `<!doctype html><html><body><h1>Desk ${path}</h1><script>
			window.frappe = { boot: {}, csrf_token: "${CSRF}",
				datetime: { now_datetime: () => "2026-11-30 09:15:00" } };
			${formScript}</script></body></html>`;
	}

	const LOGIN = `<!doctype html><html><body><form onsubmit="return false">
		<input id="login_email"><input id="login_password" type="password">
		<button class="btn-login" onclick="fetch('/api/method/login',{method:'POST',
			headers:{'Content-Type':'application/x-www-form-urlencoded'},
			body:new URLSearchParams({usr:login_email.value,pwd:login_password.value})})
			.then(r=>{ if(r.ok) location.href='/app'; })">Login</button></form></body></html>`;

	async function handle(req, res) {
		const url = new URL(req.url, "http://x");
		const body = await new Promise((ok) => {
			let b = "";
			req.on("data", (c) => (b += c));
			req.on("end", () => ok(b));
		});
		const form = Object.fromEntries(new URLSearchParams(body));
		const q = Object.fromEntries(url.searchParams);
		const authed = /sid=ok/.test(req.headers.cookie || "");

		if (url.pathname === "/login") {
			res.writeHead(200, { "Content-Type": "text/html" });
			return res.end(LOGIN);
		}
		if (url.pathname === "/api/method/login") {
			if (form.usr === "tester" && form.pwd === "secret") {
				return send(
					res,
					200,
					{ message: "Logged In" },
					{ "Set-Cookie": "sid=ok; Path=/" }
				);
			}
			return send(res, 401, { message: "Invalid Login" });
		}
		if (url.pathname.startsWith("/app")) {
			if (!authed) {
				res.writeHead(302, { Location: "/login" });
				return res.end();
			}
			res.writeHead(200, { "Content-Type": "text/html" });
			return res.end(desk(url.pathname));
		}
		if (!authed) return send(res, 403, { exc_type: "PermissionError" });
		if (req.method === "POST" && req.headers["x-frappe-csrf-token"] !== CSRF) {
			return send(res, 400, { exc_type: "CSRFTokenError" });
		}
		const cmd = url.pathname.replace("/api/method/", "");
		log.push({ cmd, form, q });

		if (cmd === "frappe.desk.form.load.getdoc") {
			const d = docs[q.name];
			return d
				? send(res, 200, { docs: [d] })
				: fail(res, "DoesNotExistError", `${q.name} not found`);
		}
		if (cmd === "frappe.client.get_value") return send(res, 200, { message: {} });
		if (cmd.endsWith("get_all_bom_details")) {
			return form.bom === "BOM-LIVE-001"
				? send(res, 200, { message: [{ item_code: "X" }] })
				: fail(res, "ValidationError", `unknown BOM ${form.bom}`);
		}
		if (cmd.endsWith("create_material_transfer_if_required")) {
			const d = docs[form.job_card];
			if (!d || d.work_order !== form.work_order) {
				return fail(res, "ValidationError", "work order does not match job card");
			}
			return send(res, 200, {});
		}
		if (cmd.endsWith("make_time_log")) {
			const args = JSON.parse(form.args);
			const d = docs[args.job_card_id];
			if (!d) return fail(res, "ValidationError", "no such job card");
			d.time_logs.push({ doctype: "Job Card Time Log", ...args });
			d.modified = `2026-11-30 09:00:${String(++tick).padStart(2, "0")}.000000`;
			return send(res, 200, {});
		}
		if (cmd === "frappe.desk.form.save.savedocs" && JSON.parse(form.doc).__islocal) {
			// New document: the desk sends a temporary name; the server assigns the real one.
			const doc = JSON.parse(form.doc);
			if (!/^new-/.test(doc.name)) return fail(res, "ValidationError", "bad temporary name");
			if (!doc.items || !doc.items.length || !doc.items[0].item_code) {
				return fail(res, "MandatoryError", "items are mandatory");
			}
			const name = `STE-LIVE-${++created}`;
			const saved = {
				...doc,
				name,
				docstatus: 0,
				modified: `2026-11-30 10:00:0${created}.000000`,
			};
			saved.items = doc.items.map((r, i) => ({
				...r,
				name: `${name}-row${i + 1}`,
				parent: name,
			}));
			for (const o of [saved, ...saved.items])
				for (const k of Object.keys(o)) if (k.startsWith("__")) delete o[k];
			docs[name] = saved;
			return send(res, 200, { docs: [saved] });
		}
		if (cmd === "run_doc_method") {
			const doc = JSON.parse(form.docs);
			const cur = docs[doc.name];
			if (!cur || doc.modified !== cur.modified) {
				return fail(
					res,
					"TimestampMismatchError",
					"Document has been modified after you opened it"
				);
			}
			cur.remarks = `${form.method} ran`;
			return send(res, 200, { docs: [cur], message: "ok" });
		}
		if (cmd === "frappe.desk.form.save.savedocs") {
			const doc = JSON.parse(form.doc);
			const cur = docs[doc.name];
			if (doc.modified !== cur.modified) {
				return fail(
					res,
					"TimestampMismatchError",
					"Document has been modified after you opened it"
				);
			}
			if (
				form.action === "Submit" &&
				requireWorkstation &&
				doc.doctype === "WO Job Card" &&
				!doc.custom_actual_workstation_
			) {
				return fail(
					res,
					"ValidationError",
					`Mention the Actual Workstation before submitting Job Card ${doc.name}`
				);
			}
			if (
				form.action === "Submit" &&
				doc.doctype === "Stock Entry" &&
				cur.remarks !== "get_items ran"
			) {
				return fail(res, "ValidationError", "run Get Items first");
			}
			const saved = { ...doc, docstatus: form.action === "Submit" ? 1 : 0 };
			saved.modified = `2026-11-30 09:01:${String(++tick).padStart(2, "0")}.000000`;
			for (const k of Object.keys(saved)) if (k.startsWith("__")) delete saved[k];
			docs[doc.name] = saved;
			return send(res, 200, { docs: [saved] });
		}
		return send(res, 404, { exc_type: "NotFound", exception: `no mock for ${cmd}` });
	}

	const server = http.createServer((req, res) => {
		handle(req, res).catch((e) => send(res, 500, { exception: String(e) }));
	});
	return {
		docs,
		log,
		listen: () =>
			new Promise((ok) =>
				server.listen(0, "127.0.0.1", () =>
					ok(`http://127.0.0.1:${server.address().port}`)
				)
			),
		close: () => new Promise((ok) => server.close(ok)),
	};
}

module.exports = { createSite };
