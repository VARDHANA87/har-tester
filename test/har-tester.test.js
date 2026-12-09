"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { build, routeToPath } = require("../src/scenario");
const { diffDoc, applyDiff } = require("../src/diff");
const { check } = require("../src/expect");
const { run, isWrite, mergeVars } = require("../src/runner");
const { writeHar, buildCreateHar, ORIGIN } = require("./fixture");
const { createSite } = require("./mock-frappe");

const harPath = writeHar();

test("routes map to desk URLs", () => {
	assert.strictEqual(routeToPath("List/WO Job Card/List"), "/app/wo-job-card");
	assert.strictEqual(routeToPath("Form/WO Job Card/JC-1"), "/app/wo-job-card/JC-1");
	assert.strictEqual(routeToPath("List/WO Job Card/Report"), "/app/wo-job-card/view/report");
	assert.strictEqual(routeToPath("Workspaces/Home"), "/app/home");
});

test("scenario drops noise, templatises names and keeps the expected failure", () => {
	const s = build(harPath);
	assert.strictEqual(s.base_url, ORIGIN);
	assert.deepStrictEqual(s.vars, { wo_job_card: "JC-REC-9", completed_qty: 10 });
	assert.deepStrictEqual(s.var_doctypes, { wo_job_card: "WO Job Card" });

	const kinds = s.steps.map((x) => x.type);
	assert.deepStrictEqual(kinds, [
		"goto",
		"goto",
		"call",
		"call",
		"call",
		"call",
		"goto",
		"save",
		"save",
		"save",
	]);
	const flat = JSON.stringify(s.steps);
	assert.ok(!flat.includes("search_link") && !flat.includes("reportview"), "noise kept");
	assert.ok(!flat.includes("JC-REC-9"), "recorded doc name leaked into steps");
	assert.ok(flat.includes("{{wo_job_card.work_order}}"), "linked work order not templated");
	assert.ok(flat.includes("{{wo_job_card.bom_no}}"), "linked BOM not templated");
	assert.strictEqual(s.steps[4].params.args.start_time, "{{now}}");
	assert.strictEqual(s.steps[5].params.args.completed_qty, "{{completed_qty}}");

	const [failSubmit, save, submit] = s.steps.slice(7);
	assert.deepStrictEqual(failSubmit.expect, {
		status: 417,
		exc_type: "ValidationError",
		message_contains:
			"Mention the Actual Workstation before submitting Job Card {{wo_job_card}}",
	});
	assert.deepStrictEqual(save.set, { custom_actual_workstation_: "Manual Deburring" });
	assert.deepStrictEqual(submit.expect, { status: 200, docstatus: 1 });
});

test("--all keeps UI chatter", () => {
	const s = build(harPath, { all: true });
	assert.ok(JSON.stringify(s.steps).includes("search_link"));
});

test("diff/patch round-trips child tables by position", () => {
	const prev = { a: 1, b: "x", rows: [{ name: "r1", qty: 1, idx: 1 }], modified: "t1" };
	const next = {
		a: 1,
		b: "y",
		rows: [
			{ name: "r1", qty: 5, idx: 1 },
			{ name: "new-row-1", doctype: "Row", qty: 2, idx: 2 },
		],
		modified: "t1",
	};
	const d = diffDoc(next, prev);
	assert.deepStrictEqual(d.set, { b: "y" });
	assert.strictEqual(d.tables.rows.length, 2);

	const live = {
		a: 1,
		b: "x",
		rows: [{ name: "other", qty: 1, idx: 1, doctype: "Row" }],
		modified: "t9",
	};
	applyDiff(live, d);
	assert.strictEqual(live.b, "y");
	assert.strictEqual(live.modified, "t9", "live timestamp must be kept");
	assert.strictEqual(live.rows[0].name, "other");
	assert.strictEqual(live.rows[0].qty, 5);
	assert.strictEqual(live.rows[1].qty, 2);
	assert.strictEqual(live.rows[1].doctype, "Row");
});

test("expectation checks", () => {
	assert.deepStrictEqual(check({ status: 200 }, { status: 200, body: {} }), []);
	assert.strictEqual(check({ status: 200 }, { status: 417, body: { exc_type: "X" } }).length, 1);
	const exc = {
		exc_type: "ValidationError",
		exception: "frappe.exceptions.ValidationError: Boom",
	};
	assert.deepStrictEqual(
		check(
			{ status: 417, exc_type: "ValidationError", message_contains: "Boom" },
			{ status: 417, body: exc }
		),
		[]
	);
	assert.strictEqual(
		check({ match: { message: { a: 1 } } }, { status: 200, body: { message: { a: 2 } } })
			.length,
		1
	);
});

test("--var keeps numeric variables numeric", () => {
	assert.deepStrictEqual(
		mergeVars({ completed_qty: 10, jc: "A" }, { completed_qty: "12", jc: "7" }),
		{
			completed_qty: 12,
			jc: "7",
		}
	);
	assert.throws(
		() => mergeVars({ completed_qty: 10 }, { completed_qty: "ten" }),
		/must be a number/
	);
});

test("write detection treats POSTed getters as reads", () => {
	assert.strictEqual(
		isWrite({ type: "call", http: "POST", path: "/api/method/a.b.get_all_bom_details" }),
		false
	);
	assert.strictEqual(
		isWrite({ type: "call", http: "POST", path: "/api/method/a.b.make_time_log" }),
		true
	);
	assert.strictEqual(isWrite({ type: "save" }), true);
});

async function replay(siteOpts, runOpts = {}, har = harPath) {
	const site = createSite(siteOpts);
	const base = await site.listen();
	const out = fs.mkdtempSync(path.join(os.tmpdir(), "har-tester-out-"));
	try {
		const report = await run(build(har), {
			baseUrl: base,
			vars: { wo_job_card: "JC-LIVE-1" },
			user: "tester",
			password: "secret",
			out,
			...runOpts,
		});
		return { report, site, out };
	} finally {
		await site.close();
	}
}

test(
	"replays the HAR in a real browser against another job card",
	{ timeout: 120000 },
	async () => {
		const { report, site, out } = await replay();
		const fails = report.steps.filter((s) => s.status !== "pass");
		assert.deepStrictEqual(fails, [], JSON.stringify(fails, null, 2));
		assert.strictEqual(site.docs["JC-LIVE-1"].docstatus, 1);
		assert.strictEqual(site.docs["JC-LIVE-1"].custom_actual_workstation_, "Manual Deburring");
		assert.strictEqual(site.docs["JC-LIVE-1"].time_logs[0].start_time, "2026-11-30 09:15:00");
		assert.strictEqual(site.docs["JC-LIVE-1"].time_logs[1].completed_qty, 10);
		assert.ok(fs.existsSync(path.join(out, "report.html")));
		assert.ok(fs.existsSync(path.join(out, "screenshots", "step-01.png")));
	}
);

test(
	"--var completed_qty overrides the recorded quantity as a number",
	{ timeout: 120000 },
	async () => {
		const { report, site } = await replay(
			{},
			{ vars: { wo_job_card: "JC-LIVE-1", completed_qty: "12" } }
		);
		assert.strictEqual(report.failed, 0);
		assert.strictEqual(site.docs["JC-LIVE-1"].time_logs[1].completed_qty, 12);
	}
);

test("flags a regression when the validation stops firing", { timeout: 120000 }, async () => {
	const { report } = await replay({ requireWorkstation: false });
	const failed = report.steps.find((s) => s.status === "fail");
	assert.ok(failed, "expected a failure");
	assert.match(failed.label, /^Submit WO Job Card JC-LIVE-1/);
	assert.match(failed.fails[0], /HTTP 200, expected 417/);
	assert.ok(report.skipped > 0, "should stop after the first failure");
});

test("--read-only runs no writes", { timeout: 120000 }, async () => {
	const { report, site } = await replay({}, { readOnly: true });
	assert.strictEqual(report.failed, 0);
	assert.ok(!site.log.some((l) => /savedocs|make_time_log|material_transfer/.test(l.cmd)));
	assert.ok(site.log.some((l) => /get_all_bom_details/.test(l.cmd)));
	assert.strictEqual(site.docs["JC-LIVE-1"].docstatus, 0);
});

const createHar = writeHar(buildCreateHar, "stock_entry.har");

test("new documents and form buttons become replayable steps", () => {
	const s = build(createHar);
	assert.deepStrictEqual(s.vars, { stock_entry: "STE-REC-7" });
	assert.deepStrictEqual(s.var_created_by, { stock_entry: 2 });
	const [open, create, form, button, submit] = s.steps;
	assert.strictEqual(open.path, "/app/stock-entry/new");
	assert.strictEqual(create.new, true);
	assert.strictEqual(create.assign, "stock_entry");
	assert.strictEqual(create.doc.items[0].item_code, "ITEM-1");
	assert.ok(!JSON.stringify(create.doc).includes("new-stock-entry"), "temporary names kept");
	assert.strictEqual(form.path, "/app/stock-entry/{{stock_entry}}");
	assert.deepStrictEqual(Object.keys(button.live_docs), ["docs"]);
	assert.strictEqual(button.live_docs.docs.name, "{{stock_entry}}");
	assert.ok(!("docs" in button.params), "stale document left in params");
	assert.strictEqual(submit.name, "{{stock_entry}}");
});

test("replays document creation, a form button and submit", { timeout: 120000 }, async () => {
	const { report, site } = await replay({}, { vars: {} }, createHar);
	const fails = report.steps.filter((s) => s.status !== "pass");
	assert.deepStrictEqual(fails, [], JSON.stringify(fails, null, 2));
	assert.strictEqual(report.vars.stock_entry, "STE-LIVE-1");
	assert.strictEqual(site.docs["STE-LIVE-1"].docstatus, 1);
	assert.ok(!site.docs["STE-REC-7"], "should not touch the recorded document");
});

test("a missing input names the folder, a hidden .har.har twin and nearby recordings", () => {
	const { kindOf } = require("../src/load");
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "har-missing-"));
	fs.writeFileSync(path.join(dir, "LOGIN.har.har"), "{}");
	fs.writeFileSync(path.join(dir, "other.har"), "{}");
	assert.throws(
		() => kindOf(path.join(dir, "LOGIN.har")),
		(e) =>
			/file not found: .*LOGIN\.har/.test(e.message) &&
			e.message.includes(`looked in: ${dir}`) &&
			/did you mean LOGIN\.har\.har\?/.test(e.message) &&
			/recordings in that folder: .*other\.har/.test(e.message)
	);
});
