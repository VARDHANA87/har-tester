// Turning recorded values into {{variables}} so a scenario can run against other records.
"use strict";

const DATETIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/;
const DAY_MS = 24 * 3600 * 1000;

// Inputs a tester usually wants to change per run. Their recorded values become defaults in
// `vars` and the steps reference them as {{completed_qty}}.
const VALUE_VARS = ["completed_qty"];

function liftValueVars(steps, vars) {
	const walk = (node) => {
		if (!node || typeof node !== "object") return;
		for (const [k, v] of Object.entries(node)) {
			if (VALUE_VARS.includes(k) && (typeof v === "number" || typeof v === "string")) {
				if (typeof v === "string" && v.includes("{{")) continue;
				let name = k;
				for (let i = 2; vars[name] !== undefined && vars[name] !== v; i++)
					name = `${k}_${i}`;
				vars[name] = v;
				node[k] = `{{${name}}}`;
			} else {
				walk(v);
			}
		}
	};
	walk(steps);
}

// Values of the main documents (e.g. the job card's work_order) that other calls reuse.
// They become {{wo_job_card.work_order}} so they follow the document chosen at run time.
function linkedFieldVars(docs, docVars) {
	const out = new Map();
	for (const [key, v] of docVars) {
		const doc = docs.get(key);
		if (!doc) continue;
		for (const [field, value] of Object.entries(doc)) {
			if (field === "name" || typeof value !== "string") continue;
			if (value.length >= 6 && /\d/.test(value) && /[-/]/.test(value) && !out.has(value)) {
				out.set(value, `${v}.${field}`);
			}
		}
	}
	return out;
}

function templatize(value, names, linkVars, recordedAt) {
	if (Array.isArray(value)) return value.map((v) => templatize(v, names, linkVars, recordedAt));
	if (value && typeof value === "object") {
		const out = {};
		for (const [k, v] of Object.entries(value)) {
			out[k] = templatize(v, names, linkVars, recordedAt);
		}
		return out;
	}
	if (typeof value !== "string") return value;
	if (names.has(value)) return `{{${names.get(value)}}}`;
	if (linkVars.has(value)) return `{{${linkVars.get(value)}}}`;
	if (DATETIME_RE.test(value)) {
		const t = Date.parse(value.replace(" ", "T") + "Z");
		if (Math.abs(t - recordedAt) < DAY_MS) return "{{now}}";
	}
	let out = value;
	for (const [name, v] of names) out = out.split(name).join(`{{${v}}}`);
	return out;
}

module.exports = { linkedFieldVars, templatize, liftValueVars };
