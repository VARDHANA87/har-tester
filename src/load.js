// Work out what each input file is (HAR, Chrome Recorder JSON or a saved scenario) and turn
// them into one scenario.
"use strict";

const fs = require("fs");
const path = require("path");
const { build } = require("./scenario");
const { readCalls } = require("./har");
const { isRecorderJson, fromRecorder } = require("./recorder");

const SCENARIO_TYPES = new Set(["goto", "call", "save", "ui", "verify_calls"]);

function readJson(file) {
	try {
		return JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
	} catch (e) {
		throw new Error(
			`${file} is not readable JSON. Use a HAR ("Save all as HAR with content") or a ` +
				`Chrome Recorder export ("Export as JSON").`
		);
	}
}

// Explain a missing input: where we looked, a likely hidden-extension mix-up (Windows hides
// extensions, so a file renamed to "LOGIN.har" is often really "LOGIN.har.har") and the
// recordings that are in that folder.
function notFoundMessage(file) {
	const full = path.resolve(file);
	const dir = path.dirname(full);
	const lines = [`file not found: ${file}`, `  looked in: ${dir}`];
	const twin = [".har", ".json"].map((ext) => full + ext).find((f) => fs.existsSync(f));
	if (twin) {
		lines.push(
			`  did you mean ${path.basename(twin)}? Windows hides file extensions, so the ` +
				`file's real name has an extra extension.`
		);
	}
	let found = [];
	try {
		found = fs.readdirSync(dir).filter((f) => /\.(har|json)$/i.test(f));
	} catch (e) {
		lines.push(`  that folder does not exist`);
	}
	if (found.length) {
		const shown = found.slice(0, 10).join(", ");
		lines.push(`  recordings in that folder: ${shown}${found.length > 10 ? ", ..." : ""}`);
	}
	return lines.join("\n");
}

function kindOf(file) {
	if (!fs.existsSync(file)) throw new Error(notFoundMessage(file));
	const data = readJson(file);
	if (data.log && Array.isArray(data.log.entries)) return { kind: "har", data };
	if (
		Array.isArray(data.steps) &&
		data.steps.length &&
		data.steps.every((s) => SCENARIO_TYPES.has(s.type))
	) {
		return { kind: "scenario", data };
	}
	if (isRecorderJson(data)) return { kind: "recorder", data };
	throw new Error(
		`${file} is neither a HAR, a Chrome Recorder export nor a har-tester scenario`
	);
}

// Writes the HAR made, in the order they happened: these must happen again when the recorded
// clicks are replayed. Includes expected failures such as a 417 validation error.
function expectedCalls(harPath) {
	const seen = new Map();
	for (const c of readCalls(harPath)) {
		if (!c.cmd || c.noise) continue;
		const isSave = c.cmd === "frappe.desk.form.save.savedocs";
		const method = c.cmd.split(".").pop();
		const write =
			isSave ||
			(c.httpMethod !== "GET" &&
				!/^(get|fetch|search|validate|load|check|has|is)_?/.test(method));
		if (!write) continue;
		const action = isSave ? c.params.action || "Save" : undefined;
		const key = JSON.stringify([c.cmd, action, c.status]);
		if (!seen.has(key))
			seen.set(key, {
				cmd: c.cmd,
				action,
				status: c.status,
				exc_type: c.excType || undefined,
			});
	}
	return [...seen.values()];
}

// files: one or more paths. Returns { scenario, kinds, sources }.
function loadInputs(files, opts = {}) {
	const inputs = files.map((f) => ({ file: f, ...kindOf(f) }));
	const kinds = inputs.map((i) => i.kind);
	const har = inputs.find((i) => i.kind === "har");
	const rec = inputs.find((i) => i.kind === "recorder");
	const saved = inputs.find((i) => i.kind === "scenario");
	if (saved) {
		if (inputs.length > 1)
			throw new Error("a saved scenario already contains everything - pass it on its own");
		return { scenario: saved.data, kinds };
	}
	if (
		inputs.filter((i) => i.kind === "har").length > 1 ||
		inputs.filter((i) => i.kind === "recorder").length > 1
	) {
		throw new Error("pass at most one HAR and one Recorder file");
	}
	if (har && !rec) return { scenario: build(har.file, opts), kinds };

	const harScenario = har ? build(har.file, opts) : null;
	const scenario = fromRecorder(rec.data, { harScenario });
	if (har) {
		const calls = expectedCalls(har.file);
		scenario.description += ` + checks from ${path.basename(har.file)}`;
		// API errors the HAR also saw (e.g. the workstation validation) are part of the flow.
		scenario.expected_errors = calls
			.filter((c) => c.status >= 400)
			.map((c) => ({ cmd: c.cmd, action: c.action, status: c.status }));
		if (calls.length) scenario.steps.push({ type: "verify_calls", calls });
	}
	return { scenario, kinds };
}

module.exports = { loadInputs, kindOf, expectedCalls, notFoundMessage };
