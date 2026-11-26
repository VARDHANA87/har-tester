// The mock desk's WO Job Card form: real buttons and fields that call the same APIs as the
// Suttatti form, so Chrome Recorder style click-through tests can run against it.
"use strict";

function jobCardForm(name) {
	return `
<div id="page-WO Job Card">
	<h2 class="title">${name}</h2>
	<span class="indicator-pill" id="pill">Draft</span>
	<label>Actual Workstation <input data-fieldname="custom_actual_workstation_" id="ws"></label>
	<button class="btn-start">Start Job</button>
	<button class="btn-complete">Complete Job</button>
	<button class="btn-submit">Submit</button>
	<div id="dialog"></div>
</div>
<script>
	const NAME = ${JSON.stringify(name)};
	async function load() {
		const r = await fetch("/api/method/frappe.desk.form.load.getdoc?doctype=WO%20Job%20Card&name=" + NAME);
		window.cur_frm = { doc: (await r.json()).docs[0] };
		const ds = cur_frm.doc.docstatus;
		pill.textContent = ds === 1 ? "Submitted" : "Draft";
		pill.className = "indicator-pill " + (ds === 1 ? "submitted" : "draft");
	}
	async function call(cmd, params) {
		const r = await fetch("/api/method/" + cmd, {
			method: "POST",
			headers: { "X-Frappe-CSRF-Token": frappe.csrf_token,
				"Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams(params),
		});
		const b = await r.json();
		dialog.className = r.status >= 400 ? "modal show" : "";
		dialog.innerHTML = r.status >= 400 ? '<div class="msgprint">' + (b.exception || "") + "</div>" : "";
		return r.status;
	}
	const now = () => frappe.datetime.now_datetime();
	const base = "suttati.suttati.doctype.wo_job_card.";
	document.querySelector(".btn-start").onclick = async () => {
		await call(base + "api.utils.create_material_transfer_if_required",
			{ work_order: cur_frm.doc.work_order, qty: "16", job_card: NAME });
		await call(base + "wo_job_card.make_time_log", { args: JSON.stringify(
			{ job_card_id: NAME, start_time: now(), employees: [{ employee: "E1" }], status: "Work In Progress" }) });
		await load();
	};
	document.querySelector(".btn-complete").onclick = async () => {
		await call(base + "wo_job_card.make_time_log", { args: JSON.stringify(
			{ job_card_id: NAME, complete_time: now(), status: "Complete", completed_qty: 10 }) });
		await load();
	};
	async function save(action) {
		await load();
		const doc = { ...cur_frm.doc, custom_actual_workstation_: ws.value || null };
		await call("frappe.desk.form.save.savedocs", { doc: JSON.stringify(doc), action });
		await load();
	}
	document.querySelector(".btn-submit").onclick = () => save("Submit");
	document.addEventListener("keydown", (e) => {
		if (e.ctrlKey && e.key.toLowerCase() === "s") { e.preventDefault(); save("Save"); }
	});
	load();
</script>`;
}

module.exports = { jobCardForm };
