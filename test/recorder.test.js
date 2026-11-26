"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { loadInputs } = require("../src/load");
const { run } = require("../src/runner");
const { writeHar } = require("./fixture");
const { writeRecording } = require("./recorder-fixture");
const { createSite } = require("./mock-frappe");

const recPath = writeRecording();
const harPath = writeHar();

test("Recorder JSON becomes UI steps without the recorded login", () => {
	const { scenario: s, kinds } = loadInputs([recPath]);
	assert.deepStrictEqual(kinds, ["recorder"]);
	const flat = JSON.stringify(s);
	assert.ok(!flat.includes("Sup3r-Secret!"), "password leaked into the scenario");
	assert.ok(!flat.includes("someone@example.test"), "login email kept");
	assert.ok(!JSON.stringify(s.steps).includes("JC-REC-9"), "recorded document name kept");
	assert.deepStrictEqual(s.vars, { wo_job_card: "JC-REC-9" });
	assert.deepStrictEqual(s.viewport, { width: 1280, height: 800 });
	assert.match(s.warnings.join(), /dropped 4 login step/);
	const actions = s.steps.map((x) => x.action);
	assert.deepStrictEqual(actions, [
		"navigate",
		"click",
		"click",
		"click",
		"click",
		"change",
		"press",
		"click",
		"waitForElement",
	]);
	assert.strictEqual(s.steps[0].path, "/app/wo-job-card/{{wo_job_card}}");
	assert.strictEqual(s.steps[6].key, "Control+s");
});

test("Recorder + HAR: HAR supplies variable names, expected errors and call checks", () => {
	const { scenario: s, kinds } = loadInputs([recPath, harPath]);
	assert.deepStrictEqual(kinds, ["recorder", "har"]);
	assert.deepStrictEqual(s.var_doctypes, { wo_job_card: "WO Job Card" });
	assert.deepStrictEqual(s.expected_errors, [
		{ cmd: "frappe.desk.form.save.savedocs", action: "Submit", status: 417 },
	]);
	const verify = s.steps[s.steps.length - 1];
	assert.strictEqual(verify.type, "verify_calls");
	const keys = verify.calls.map(
		(c) => `${c.cmd.split(".").pop()}:${c.action || ""}:${c.status}`
	);
	assert.deepStrictEqual(keys, [
		"create_material_transfer_if_required::200",
		"make_time_log::200",
		"savedocs:Submit:417",
		"savedocs:Save:200",
		"savedocs:Submit:200",
	]);
});

async function replay(files, siteOpts = {}) {
	const site = createSite(siteOpts);
	const base = await site.listen();
	const out = fs.mkdtempSync(path.join(os.tmpdir(), "har-tester-out-"));
	try {
		const report = await run(loadInputs(files).scenario, {
			baseUrl: base,
			vars: { wo_job_card: "JC-LIVE-1" },
			user: "tester",
			password: "secret",
			out,
		});
		return { report, site };
	} finally {
		await site.close();
	}
}

test(
	"clicks through the real form and checks it against the HAR",
	{ timeout: 120000 },
	async () => {
		const { report, site } = await replay([recPath, harPath]);
		const bad = report.steps.filter((s) => s.status !== "pass");
		assert.deepStrictEqual(bad, [], JSON.stringify(bad, null, 2));
		const doc = site.docs["JC-LIVE-1"];
		assert.strictEqual(doc.docstatus, 1);
		assert.strictEqual(doc.custom_actual_workstation_, "CPR");
		const submitStep = report.steps.find((s) => /btn-submit|Submit/.test(s.label) && s.note);
		assert.match(submitStep.note, /expected, the HAR recorded the same error/);
	}
);

test(
	"Recorder alone: an API error during a click fails that step",
	{ timeout: 120000 },
	async () => {
		const { report } = await replay([recPath]);
		const failed = report.steps.find((s) => s.status === "fail");
		assert.ok(failed, "expected a failure");
		assert.match(failed.fails[0], /savedocs \(Submit\) returned HTTP 417/);
	}
);

test("Recorder + HAR: a validation that stops firing is caught", { timeout: 120000 }, async () => {
	const { report } = await replay([recPath, harPath], { requireWorkstation: false });
	const failed = report.steps.find((s) => s.status === "fail");
	assert.ok(failed, "expected a failure");
	assert.strictEqual(failed.type, "verify_calls");
	assert.match(failed.fails.join(), /savedocs \(Submit\) returned HTTP 200, expected 417/);
});
