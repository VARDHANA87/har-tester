// Drive a real Chromium browser through a scenario and record what happened.
"use strict";

const fs = require("fs");
const path = require("path");
const { callStep, saveDoc, resolve } = require("./browser-api");
const { returnedName } = require("./doc-steps");
const { runUi, uiLabel } = require("./ui");
const { trackApi, apiIdle, verifyCalls } = require("./api-log");
const { check } = require("./expect");
const { writeReport } = require("./report");

function loadPlaywright() {
	try {
		return require("playwright");
	} catch (e) {
		throw new Error("playwright is not installed: run `npm install` in the har-tester folder");
	}
}

async function login(page, base, opts) {
	await page.goto(`${base}/login`, { waitUntil: "domcontentloaded" });
	const hasForm = await page.locator("#login_email").count();
	if (hasForm) {
		await page.fill("#login_email", opts.user);
		await page.fill("#login_password", opts.password);
		await Promise.all([
			page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 }),
			page.click(".btn-login"),
		]);
	} else {
		const r = await page.request.post(`${base}/api/method/login`, {
			form: { usr: opts.user, pwd: opts.password },
		});
		if (!r.ok()) throw new Error(`login failed: HTTP ${r.status()}`);
	}
	await page.goto(`${base}/app`, { waitUntil: "domcontentloaded" });
	await waitForDesk(page, base);
}

async function waitForDesk(page, base) {
	if (new URL(page.url()).pathname.startsWith("/login")) {
		throw new Error("not logged in (redirected to /login) - check the credentials");
	}
	await page.waitForFunction(() => window.frappe && frappe.boot && frappe.csrf_token, null, {
		timeout: 30000,
	});
}

async function settle(page) {
	await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
}

// Visible Frappe message dialogs (msgprint / throw) after a page load.
async function uiMessages(page) {
	return page
		.locator(".modal.show .msgprint")
		.allInnerTexts()
		.then((t) => t.map((s) => s.trim()).filter(Boolean))
		.catch(() => []);
}

async function runGoto(page, base, step) {
	await page.goto(base + step.path, { waitUntil: "domcontentloaded" });
	await waitForDesk(page, base);
	if (step.form) {
		await page
			.waitForFunction(
				(name) => window.cur_frm && cur_frm.doc && cur_frm.doc.name === name,
				step.form.name,
				{ timeout: 30000 }
			)
			.catch(() => {
				throw new Error(
					`${step.form.doctype} form "${step.form.name}" did not open within 30s ` +
						`(does it exist and can this user read it?)`
				);
			});
	}
	await settle(page);
	return { fails: [], ui_messages: await uiMessages(page) };
}

// Frappe sends most whitelisted calls as POST, so judge by the method name too.
const READ_NAME_RE = /^(get|fetch|search|validate|load|check|has|is)_?/;

function isWrite(step) {
	if (step.type === "save" || step.type === "verify_calls") return true;
	if (step.type === "ui")
		return ["click", "doubleClick", "change", "press"].includes(step.action);
	if (step.type !== "call" || step.http === "GET") return false;
	if (step.write !== undefined) return !!step.write; // explicit override in the scenario
	const method = String(step.path).split("/").pop().split(".").pop();
	return !READ_NAME_RE.test(method);
}

function selected(index, only) {
	if (!only) return true;
	return only.some(([a, b]) => index >= a && index <= b);
}

async function run(scenario, opts) {
	const { chromium } = loadPlaywright();
	const base = (opts.baseUrl || scenario.base_url || "").replace(/\/$/, "");
	if (!base) throw new Error("no base URL: pass --base-url");
	const outDir = opts.out;
	fs.mkdirSync(path.join(outDir, "screenshots"), { recursive: true });

	const ctx = {
		vars: mergeVars(scenario.vars || {}, opts.vars || {}),
		varDoctypes: scenario.var_doctypes || {},
	};
	const launch = { headless: !opts.headed, slowMo: opts.slowMo || 0 };
	if (process.env.CHROMIUM_PATH) launch.executablePath = process.env.CHROMIUM_PATH;
	const browser = await chromium.launch(launch);
	const context = await browser.newContext({
		baseURL: base,
		ignoreHTTPSErrors: !!opts.insecure,
		viewport: scenario.viewport || { width: 1440, height: 900 },
		storageState: opts.storageState || undefined,
	});
	const page = await context.newPage();
	const api = trackApi(page);
	const jsErrors = [];
	page.on("pageerror", (err) => jsErrors.push(String(err.message || err)));

	const results = [];
	const started = new Date();
	let aborted = false;
	try {
		if (!opts.storageState) await login(page, base, opts);
		else await page.goto(`${base}/app`).then(() => waitForDesk(page, base));

		for (const [i, raw] of scenario.steps.entries()) {
			const n = i + 1;
			const r = { n, type: raw.type, label: label(raw), status: "pass", fails: [] };
			results.push(r);
			if (aborted || !selected(n, opts.only)) {
				r.status = "skipped";
				continue;
			}
			if (opts.readOnly && isWrite(raw)) {
				r.status = "skipped";
				r.note = "write step skipped (--read-only)";
				continue;
			}
			jsErrors.length = 0;
			api.beginStep(n);
			const t0 = Date.now();
			try {
				const step = await resolve(page, raw, ctx);
				r.label = label(step);
				if (step.type === "goto") {
					Object.assign(r, await runGoto(page, base, step));
				} else if (step.type === "ui") {
					await runUi(page, base, step);
					if (step.action === "navigate" && step.path.startsWith("/app"))
						await waitForDesk(page, base);
					await apiIdle(page, api);
					r.ui_messages = await uiMessages(page);
					for (const l of api.log.filter((x) => x.step === n && x.status >= 400)) {
						const expected = (scenario.expected_errors || []).some(
							(e) =>
								e.cmd === l.cmd &&
								e.status === l.status &&
								(!e.action || e.action === l.action)
						);
						const what = `${l.cmd}${l.action ? ` (${l.action})` : ""} returned HTTP ${
							l.status
						}`;
						if (expected)
							r.note = `${what} - expected, the HAR recorded the same error`;
						else r.fails.push(what);
					}
				} else if (step.type === "verify_calls") {
					r.fails = verifyCalls(step.calls, api.log);
				} else {
					const res =
						step.type === "save"
							? await saveDoc(page, step)
							: await callStep(page, step);
					r.http_status = res.status;
					r.fails = check(step.expect, res);
					if (r.fails.length) r.response = res.body;
					// A step that created a document: later steps use the name the server chose.
					const created = returnedName(res.body);
					if (step.assign && created && !r.fails.length) {
						ctx.vars[step.assign] = created.name;
						r.note = `created ${created.doctype} ${created.name} -> {{${step.assign}}}`;
					}
				}
			} catch (err) {
				r.fails.push(String(err.message || err).split("\n")[0]);
			}
			r.ms = Date.now() - t0;
			r.js_errors = [...jsErrors];
			if (opts.strict && jsErrors.length) r.fails.push(`uncaught JS error: ${jsErrors[0]}`);
			if (r.fails.length) r.status = "fail";
			const isNav = raw.type === "goto" || (raw.type === "ui" && raw.action === "navigate");
			if (isNav || r.status === "fail") {
				r.screenshot = `screenshots/step-${String(n).padStart(2, "0")}.png`;
				await page.screenshot({ path: path.join(outDir, r.screenshot) }).catch(() => {});
			}
			opts.onStep && opts.onStep(r);
			if (r.status === "fail" && !opts.continueOnFail) aborted = true;
		}
	} finally {
		await browser.close();
	}
	const report = {
		scenario: scenario.description,
		base_url: base,
		vars: ctx.vars,
		started: started.toISOString(),
		finished: new Date().toISOString(),
		passed: results.filter((r) => r.status === "pass").length,
		failed: results.filter((r) => r.status === "fail").length,
		skipped: results.filter((r) => r.status === "skipped").length,
		steps: results,
	};
	writeReport(outDir, report);
	return report;
}

// --var values arrive as text; keep them numeric where the scenario's default is a number.
function mergeVars(defaults, overrides) {
	const out = { ...defaults };
	for (const [k, v] of Object.entries(overrides)) {
		const numeric = typeof defaults[k] === "number";
		if (numeric && (v.trim() === "" || isNaN(Number(v)))) {
			throw new Error(`--var ${k} must be a number, got "${v}"`);
		}
		out[k] = numeric ? Number(v) : v;
	}
	return out;
}

function label(step) {
	if (step.type === "ui") return uiLabel(step);
	if (step.type === "verify_calls")
		return `check ${step.calls.length} recorded server action(s) happened`;
	if (step.type === "goto") return `open ${step.path}`;
	if (step.type === "save" && step.new) return `${step.action} new ${step.doctype}`;
	if (step.type === "save") return `${step.action} ${step.doctype} ${step.name}`;
	return `${step.http} ${String(step.path).replace("/api/method/", "")}`;
}

module.exports = { run, label, isWrite, mergeVars };
