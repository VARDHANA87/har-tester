// Interactive mode: `har-tester my-flow.har` (or drag a .har onto har-tester.cmd).
// Reads the HAR, writes a clean scenario next to it, asks only for what it needs, runs the test
// and opens the report.
"use strict";

const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { execFile } = require("child_process");
const { build } = require("./scenario");
const { run, label, isWrite } = require("./runner");

// Line-based prompts that also work when answers are piped in (lines are queued, not lost).
function prompter() {
	const tty = !!process.stdin.isTTY;
	const rl = readline.createInterface({
		input: process.stdin,
		output: process.stdout,
		terminal: tty,
	});
	const queue = [];
	const waiters = [];
	let closed = false;
	let muted = false;
	rl.on("line", (l) => (waiters.length ? waiters.shift()(l) : queue.push(l)));
	rl.on("close", () => {
		closed = true;
		while (waiters.length) waiters.shift()(null);
	});
	const echo = rl._writeToOutput.bind(rl);
	rl._writeToOutput = (s) =>
		muted && !/[\r\n]/.test(s) ? process.stdout.write("*".repeat(s.length)) : echo(s);
	const next = () =>
		new Promise((ok) =>
			queue.length ? ok(queue.shift()) : closed ? ok(null) : waiters.push(ok)
		);
	const prompt = async (question, def, secret) => {
		const hint = def !== undefined && def !== "" ? ` [${def}]` : "";
		process.stdout.write(`${question}${hint}: `);
		muted = !!secret;
		const a = await next();
		muted = false;
		if (!tty || secret) process.stdout.write("\n");
		if (a === null) throw new Error("input ended before all questions were answered");
		return a.trim() === "" ? def : a.trim();
	};
	return {
		ask: (q, def) => prompt(q, def, false),
		secret: (q) => prompt(q, "", true),
		close: () => rl.close(),
	};
}

const yes = (a) => /^y(es)?$/i.test(String(a || ""));

function openFile(file) {
	const cmd =
		process.platform === "win32" ? "cmd" : process.platform === "darwin" ? "open" : "xdg-open";
	const args = process.platform === "win32" ? ["/c", "start", "", file] : [file];
	execFile(cmd, args, () => {});
}

async function wizard(harPath, opts = {}) {
	if (!fs.existsSync(harPath)) throw new Error(`file not found: ${harPath}`);
	const scenarioPath = harPath.replace(/\.har$/i, "") + ".scenario.json";
	const rl = prompter();
	try {
		let scenario;
		if (
			fs.existsSync(scenarioPath) &&
			yes(await rl.ask(`Use your edited ${path.basename(scenarioPath)}? (y/n)`, "y"))
		) {
			scenario = JSON.parse(fs.readFileSync(scenarioPath, "utf8"));
		} else {
			scenario = build(harPath, opts);
			if (!scenario.steps.length) {
				throw new Error(
					"no Frappe API calls found in this HAR. Record with DevTools > Network open, " +
						"'Preserve log' ticked, and save with 'Save all as HAR with content'."
				);
			}
			fs.writeFileSync(scenarioPath, JSON.stringify(scenario, null, 2) + "\n");
		}

		const writes = scenario.steps.filter(isWrite).length;
		console.log(
			`\nRecorded on ${scenario.base_url}: ${scenario.steps.length} steps (${writes} change data)`
		);
		scenario.steps.forEach((s, i) =>
			console.log(
				`  ${String(i + 1).padStart(2)}. ${label(s)}${isWrite(s) ? "  [write]" : ""}`
			)
		);
		console.log(
			`Scenario saved to ${scenarioPath} (edit it to change steps or expectations)\n`
		);

		const created = scenario.var_created_by || {};
		const vars = {};
		for (const [name, value] of Object.entries(scenario.vars || {})) {
			if (created[name]) {
				console.log(`{{${name}}} is created by step ${created[name]} - nothing to enter`);
				continue;
			}
			const doctype = (scenario.var_doctypes || {})[name];
			const what = doctype ? `${doctype} to use` : name;
			vars[name] = String(await rl.ask(`${what} ({{${name}}})`, value));
		}
		const baseUrl = await rl.ask("Site URL", scenario.base_url);
		const user = await rl.ask("Login user", process.env.HAR_TESTER_USER || "");
		const password = process.env.HAR_TESTER_PASSWORD || (await rl.secret("Password"));

		let readOnly = true;
		if (writes) {
			console.log(`\n${writes} step(s) will really save/submit data on ${baseUrl}.`);
			readOnly = !yes(
				await rl.ask("Run them too? Type 'yes' to allow writes, Enter for read-only", "no")
			);
		}
		const headed = yes(await rl.ask("Show the browser while it runs? (y/n)", "y"));
		rl.close();

		const stamp = new Date().toISOString().replace(/[:.]/g, "-");
		const out = path.join(path.dirname(path.resolve(harPath)), "har-test-results", stamp);
		console.log(readOnly ? "\nRunning read-only...\n" : "\nRunning...\n");
		const report = await run(scenario, {
			...opts,
			baseUrl,
			vars,
			user,
			password,
			readOnly,
			headed,
			out,
			onStep: opts.onStep,
		});
		const reportFile = path.join(out, "report.html");
		console.log(
			`\n${report.passed} passed, ${report.failed} failed, ${report.skipped} skipped`
		);
		console.log(`Report: ${reportFile}`);
		openFile(reportFile);
		return report;
	} finally {
		rl.close();
	}
}

module.exports = { wizard };
