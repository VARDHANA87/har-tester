#!/usr/bin/env node
// har-tester: turn a browser HAR recording of a Frappe/ERPNext session into a replayable,
// browser-driven regression test.
"use strict";

const fs = require("fs");
const path = require("path");
const { loadInputs } = require("../src/load");
const { run, label, isWrite } = require("../src/runner");

const USAGE = `Usage:
  har-tester <files>                    Guided mode: reads the files, asks what it needs,
                                        runs the test and opens the report
  har-tester plan     <files>           Show the steps that will run
  har-tester generate <files> [-o out]  Write an editable scenario file
  har-tester run      <files> [options]

<files> is one of:
  flow.har                              Replay the recorded API calls through the browser
  recording.json                        Chrome Recorder export: replay the clicks and typing
  recording.json flow.har               Replay the clicks; check results against the HAR
  flow.scenario.json                    A scenario saved by generate / guided mode

Run options:
  --base-url URL        Site to test (default: the site the HAR was recorded on)
  --var name=value      Override a scenario variable, e.g. --var wo_job_card=U5-26-27JOB30999
  --user USER           Login user (or HAR_TESTER_USER). Password comes from HAR_TESTER_PASSWORD
  --storage-state FILE  Reuse a saved Playwright login state instead of logging in
  --read-only           Skip every step that writes data (saves and POST calls)
  --steps 1-5,9         Run only these step numbers
  --continue-on-fail    Keep going after a failed step (default: stop)
  --strict              Fail a step when the page throws an uncaught JS error
  --headed              Show the browser window;  --slow-mo MS slows every action
  --insecure            Accept self-signed HTTPS certificates
  --out DIR             Where to write report.html (default: har-test-results/<timestamp>)

Generate/plan options:
  --all                 Keep UI chatter (search_link, validate_link, list counts, ...)
`;

function parseArgs(argv) {
	const opts = { vars: {}, _: [] };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		const next = () => {
			if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) {
				throw new Error(`${a} needs a value`);
			}
			return argv[++i];
		};
		if (a === "--var") {
			const [k, ...v] = next().split("=");
			opts.vars[k] = v.join("=");
		} else if (a === "--steps") {
			opts.only = next()
				.split(",")
				.map((p) => p.split("-").map(Number))
				.map(([a, b]) => [a, b || a]);
		} else if (a === "-o" || a === "--output") opts.output = next();
		else if (a === "--base-url") opts.baseUrl = next();
		else if (a === "--user") opts.user = next();
		else if (a === "--storage-state") opts.storageState = next();
		else if (a === "--out") opts.out = next();
		else if (a === "--slow-mo") opts.slowMo = Number(next());
		else if (a === "--read-only") opts.readOnly = true;
		else if (a === "--continue-on-fail") opts.continueOnFail = true;
		else if (a === "--strict") opts.strict = true;
		else if (a === "--headed") opts.headed = true;
		else if (a === "--insecure") opts.insecure = true;
		else if (a === "--all") opts.all = true;
		else if (a === "-h" || a === "--help") opts.help = true;
		else if (a.startsWith("-")) throw new Error(`unknown option ${a}`);
		else opts._.push(a);
	}
	return opts;
}

function loadScenario(files, opts) {
	const { scenario } = loadInputs(files, opts);
	for (const w of scenario.warnings || []) console.log(`note: ${w}`);
	return scenario;
}

function printPlan(s) {
	console.log(`${s.description}\nSite: ${s.base_url}`);
	for (const [k, v] of Object.entries(s.vars)) console.log(`Variable {{${k}}} = ${v}`);
	s.steps.forEach((step, i) => {
		const exp = step.expect ? ` -> expect ${JSON.stringify(step.expect)}` : "";
		const w = isWrite(step) ? " [write]" : "";
		console.log(`${String(i + 1).padStart(3)}. ${label(step)}${w}${exp}`);
		if (
			step.type === "save" &&
			(Object.keys(step.set).length || Object.keys(step.tables).length)
		) {
			console.log(
				`       changes: ${JSON.stringify({ set: step.set, tables: step.tables })}`
			);
		}
	});
}

function printStep(r) {
	const mark = { pass: "PASS", fail: "FAIL", skipped: "SKIP" }[r.status];
	console.log(
		`${mark} ${String(r.n).padStart(3)}. ${r.label}${r.ms != null ? ` (${r.ms} ms)` : ""}`
	);
	for (const f of r.fails) console.log(`       ${f}`);
	if (r.note && r.status !== "skipped") console.log(`       ${r.note}`);
}

async function main() {
	const argv = process.argv.slice(2);
	if (argv[0] && /\.(har|json)$/i.test(argv[0])) {
		const opts = parseArgs(argv);
		const { wizard } = require("../src/wizard");
		opts.onStep = printStep;
		const report = await wizard(opts._, opts);
		process.exitCode = report.failed ? 1 : 0;
		return;
	}
	const [cmd, ...rest] = argv;
	const opts = parseArgs(rest);
	if (!cmd || opts.help || !opts._[0]) return console.log(USAGE);
	const file = opts._[0];
	const scenario = loadScenario(opts._, opts);

	if (cmd === "plan") return printPlan(scenario);
	if (cmd === "generate") {
		const out =
			opts.output || file.replace(/(\.scenario)?\.(har|json)$/i, "") + ".scenario.json";
		fs.writeFileSync(out, JSON.stringify(scenario, null, 2) + "\n");
		return console.log(`Wrote ${out} (${scenario.steps.length} steps)`);
	}
	if (cmd !== "run") throw new Error(`unknown command ${cmd}\n\n${USAGE}`);

	opts.user = opts.user || process.env.HAR_TESTER_USER;
	opts.password = process.env.HAR_TESTER_PASSWORD;
	if (!opts.storageState && !(opts.user && opts.password)) {
		throw new Error("set HAR_TESTER_USER and HAR_TESTER_PASSWORD, or pass --storage-state");
	}
	const stamp = new Date().toISOString().replace(/[:.]/g, "-");
	opts.out = opts.out || path.join("har-test-results", stamp);
	opts.onStep = printStep;
	const report = await run(scenario, opts);
	console.log(
		`\n${report.passed} passed, ${report.failed} failed, ${report.skipped} skipped` +
			`\nReport: ${path.join(opts.out, "report.html")}`
	);
	process.exitCode = report.failed ? 1 : 0;
}

main().catch((err) => {
	console.error(`har-tester: ${err.message}`);
	process.exitCode = 2;
});
