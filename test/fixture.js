// Build a small synthetic HAR that mirrors the shape of a real Chrome export of the
// WO Job Card flow (start job -> complete -> failed submit -> set workstation -> submit).
// Real HAR files contain session tokens and personal data, so none are committed.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");

const ORIGIN = "https://erp.example.test";
let clock = Date.parse("2026-11-26T14:25:53Z");

function entry(method, cmd, { query, form, status = 200, body = {} } = {}) {
	clock += 2000;
	const qs = query ? "?" + new URLSearchParams(query) : "";
	const e = {
		startedDateTime: new Date(clock).toISOString(),
		request: { method, url: `${ORIGIN}/api/method/${cmd}${qs}`, headers: [] },
		response: {
			status,
			content: { mimeType: "application/json", text: JSON.stringify(body) },
		},
	};
	if (form) {
		const text = new URLSearchParams(
			Object.entries(form).map(([k, v]) => [
				k,
				typeof v === "string" ? v : JSON.stringify(v),
			])
		).toString();
		// Chrome stores both the raw text and URL-encoded params.
		e.request.postData = {
			mimeType: "application/x-www-form-urlencoded; charset=UTF-8",
			text,
			params: text
				.split("&")
				.map((p) => ({ name: p.split("=")[0], value: p.split("=")[1] })),
		};
	}
	return e;
}

function local(ms) {
	// "YYYY-MM-DD HH:mm:ss" as the desk would send it.
	return new Date(ms).toISOString().replace("T", " ").slice(0, 19);
}

function buildHar() {
	const v1 = {
		doctype: "WO Job Card",
		name: "JC-REC-9",
		docstatus: 0,
		modified: "2026-11-26 19:55:00.000000",
		work_order: "MFG-WO-REC-9",
		bom_no: "BOM-REC-009",
		custom_actual_workstation_: null,
		time_logs: [],
	};
	const v2 = { ...v1, modified: "2026-11-26 19:56:55.000000" };
	const v3 = {
		...v2,
		custom_actual_workstation_: "Manual Deburring",
		modified: "2026-11-26 19:57:27.000000",
	};
	const v4 = { ...v3, docstatus: 1, modified: "2026-11-26 19:57:41.000000" };
	const routes = (route) => ({ routes: [{ creation: "2026-11-26 19:55:43", route }] });
	const err = "Mention the Actual Workstation before submitting Job Card JC-REC-9";

	const entries = [
		entry("POST", "frappe.desk.doctype.route_history.route_history.deferred_insert", {
			form: routes("List/WO Job Card/List"),
		}),
		entry("POST", "frappe.desk.reportview.get", { form: { doctype: "WO Job Card" } }),
		entry("POST", "frappe.desk.search.search_link", {
			form: { txt: "", doctype: "Employee" },
		}),
		entry("GET", "frappe.desk.form.load.getdoc", {
			query: { doctype: "WO Job Card", name: "JC-REC-9", _: "1795702923620" },
			body: { docs: [v1] },
		}),
		entry(
			"POST",
			"suttati.suttati.doctype.wo_job_card.doc_events.utility_functions.get_all_bom_details",
			{
				form: { bom: "BOM-REC-009" },
				body: { message: [] },
			}
		),
		entry(
			"POST",
			"suttati.suttati.doctype.wo_job_card.api.utils.create_material_transfer_if_required",
			{
				form: { work_order: "MFG-WO-REC-9", qty: "16", job_card: "JC-REC-9" },
			}
		),
		entry("POST", "suttati.suttati.doctype.wo_job_card.wo_job_card.make_time_log", {
			form: {
				args: {
					job_card_id: "JC-REC-9",
					start_time: local(clock),
					employees: [{ employee: "E1" }],
				},
			},
		}),
		entry("POST", "suttati.suttati.doctype.wo_job_card.wo_job_card.make_time_log", {
			form: {
				args: {
					job_card_id: "JC-REC-9",
					complete_time: local(clock),
					status: "Complete",
					completed_qty: 10,
				},
			},
		}),
		entry("GET", "frappe.desk.form.load.getdoc", {
			query: { doctype: "WO Job Card", name: "JC-REC-9" },
			body: { docs: [v2] },
		}),
		entry("POST", "frappe.desk.form.save.savedocs", {
			form: { doc: v2, action: "Submit" },
			status: 417,
			body: {
				exc_type: "ValidationError",
				exception: `frappe.exceptions.ValidationError: ${err}`,
				_server_messages: JSON.stringify([
					JSON.stringify({ message: "Only 10 of 16 done" }),
				]),
			},
		}),
		entry("POST", "frappe.desk.form.save.savedocs", {
			form: {
				doc: { ...v2, custom_actual_workstation_: "Manual Deburring" },
				action: "Save",
			},
			body: { docs: [v3] },
		}),
		entry("POST", "frappe.desk.form.save.savedocs", {
			form: { doc: v3, action: "Submit" },
			body: { docs: [v4] },
		}),
	];
	entries.push({
		startedDateTime: new Date(clock).toISOString(),
		request: {
			method: "GET",
			url: `${ORIGIN}/assets/frappe/dist/js/desk.bundle.js`,
			headers: [],
		},
		response: { status: 200, content: {} },
	});
	return { log: { version: "1.2", creator: { name: "WebInspector" }, pages: [], entries } };
}

// A second flow: create a new Stock Entry, open it, press a form button, submit.
function buildCreateHar() {
	const tmp = "new-stock-entry-x1y2z3";
	const draft = {
		doctype: "Stock Entry",
		name: tmp,
		__islocal: 1,
		__unsaved: 1,
		docstatus: 0,
		stock_entry_type: "Material Transfer",
		items: [
			{
				doctype: "Stock Entry Detail",
				name: "new-stock-entry-detail-a1",
				__islocal: 1,
				item_code: "ITEM-1",
				qty: 4,
				idx: 1,
			},
		],
	};
	const saved = {
		...draft,
		name: "STE-REC-7",
		modified: "2026-11-26 20:00:00.000000",
		items: [{ ...draft.items[0], name: "row-rec-1", parent: "STE-REC-7" }],
	};
	delete saved.__islocal;
	delete saved.__unsaved;
	delete saved.items[0].__islocal;
	const afterBtn = {
		...saved,
		remarks: "get_items ran",
		modified: "2026-11-26 20:00:05.000000",
	};
	const routes = (route) => ({ routes: [{ creation: "2026-11-26 19:59:00", route }] });
	const entries = [
		entry("POST", "frappe.desk.doctype.route_history.route_history.deferred_insert", {
			form: routes(`Form/Stock Entry/${tmp}`),
		}),
		entry("POST", "frappe.desk.form.save.savedocs", {
			form: { doc: draft, action: "Save" },
			body: { docs: [saved] },
		}),
		entry("GET", "frappe.desk.form.load.getdoc", {
			query: { doctype: "Stock Entry", name: "STE-REC-7" },
			body: { docs: [saved] },
		}),
		entry("POST", "run_doc_method", {
			form: { docs: saved, method: "get_items", args: "" },
			body: { docs: [afterBtn], message: "ok" },
		}),
		entry("POST", "frappe.desk.form.save.savedocs", {
			form: { doc: afterBtn, action: "Submit" },
			body: { docs: [{ ...afterBtn, docstatus: 1 }] },
		}),
	];
	return { log: { version: "1.2", creator: { name: "WebInspector" }, pages: [], entries } };
}

function writeHar(build = buildHar, name = "job_card.har") {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "har-tester-"));
	const file = path.join(dir, name);
	fs.writeFileSync(file, JSON.stringify(build()));
	return file;
}

module.exports = { writeHar, buildCreateHar, ORIGIN };
