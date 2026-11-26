// Convert a Chrome DevTools Recorder export (JSON) into scenario steps that click and type in
// the real UI. Optionally combine it with a HAR of the same flow, which supplies the checks.
"use strict";

const { templatize } = require("./vars");

const MODIFIERS = new Set(["Control", "Shift", "Alt", "Meta"]);
const LOGIN_SEL_RE = /login_email|login_password|btn-login|type="?password/i;
const SKIP_DOC_SEGMENTS = new Set(["new", "view", "list", "report"]);

function isRecorderJson(obj) {
	return (
		!!obj &&
		Array.isArray(obj.steps) &&
		obj.steps.some((s) => s && ["navigate", "click", "change", "setViewport"].includes(s.type))
	);
}

// Recorder selectors are a list of alternatives; each alternative is a chain (string or array).
const normSelectors = (sels) =>
	(sels || []).map((alt) => (Array.isArray(alt) ? alt : [alt])).filter((alt) => alt.length);

const isLoginStep = (s) =>
	JSON.stringify(s.selectors || []).match(LOGIN_SEL_RE) !== null ||
	(s.type === "change" && /password/i.test(JSON.stringify(s.selectors || [])));

// "/app/wo-job-card/U5-26-27JOB30848" -> { slug: "wo-job-card", name: "U5-26-27JOB30848" }
function docFromPath(pathname) {
	const m = decodeURIComponent(pathname).match(/^\/app\/([\w-]+)\/([^/?#]+)$/);
	if (!m || SKIP_DOC_SEGMENTS.has(m[2]) || /^new-/.test(m[2])) return null;
	return { slug: m[1], name: m[2] };
}

function fromRecorder(rec, { harScenario } = {}) {
	const steps = [];
	const warnings = [];
	const held = new Set(); // modifier keys currently held down
	let origin = null;
	let viewport = null;
	let onLogin = false;
	let droppedLogin = 0;

	for (const s of rec.steps) {
		if (!s || !s.type) continue;
		if (s.type === "setViewport") {
			viewport = { width: s.width, height: s.height };
			continue;
		}
		if (s.type === "navigate") {
			const url = new URL(s.url);
			origin = origin || url.origin;
			onLogin = url.pathname.startsWith("/login");
			if (!onLogin)
				steps.push({
					type: "ui",
					action: "navigate",
					path: decodeURI(url.pathname + url.search),
				});
		} else if (onLogin || isLoginStep(s)) {
			droppedLogin++; // the runner logs in itself; never keep typed credentials
		} else if (["click", "doubleClick", "hover"].includes(s.type)) {
			const step = { type: "ui", action: s.type, selectors: normSelectors(s.selectors) };
			if (s.button && s.button !== "primary")
				step.button = s.button === "secondary" ? "right" : s.button;
			steps.push(step);
		} else if (s.type === "change") {
			steps.push({
				type: "ui",
				action: "change",
				selectors: normSelectors(s.selectors),
				value: s.value,
			});
		} else if (s.type === "keyDown") {
			if (MODIFIERS.has(s.key)) held.add(s.key);
			else steps.push({ type: "ui", action: "press", key: [...held, s.key].join("+") });
		} else if (s.type === "keyUp") {
			held.delete(s.key);
		} else if (s.type === "scroll") {
			const step = { type: "ui", action: "scroll", x: s.x || 0, y: s.y || 0 };
			if (s.selectors) step.selectors = normSelectors(s.selectors);
			steps.push(step);
		} else if (s.type === "waitForElement") {
			steps.push({
				type: "ui",
				action: "waitForElement",
				selectors: normSelectors(s.selectors),
				visible: s.visible !== false,
			});
		} else if (s.type === "waitForExpression") {
			steps.push({ type: "ui", action: "waitForExpression", expression: s.expression });
		} else if (s.type !== "close" && s.type !== "customStep") {
			warnings.push(`skipped unsupported Recorder step "${s.type}"`);
		}
		// Clicks that navigated (e.g. a link or the login button) say where they went.
		for (const e of s.assertedEvents || []) {
			if (e.type === "navigation" && e.url)
				onLogin = new URL(e.url).pathname.startsWith("/login");
		}
	}
	if (droppedLogin)
		warnings.push(`dropped ${droppedLogin} login step(s): the tool logs in itself`);

	// Documents opened in the recording become variables. Reuse the HAR's names when both
	// files describe the same document, so --var works the same way for both.
	const vars = {};
	const varDoctypes = {};
	const names = new Map();
	if (harScenario) {
		for (const [v, value] of Object.entries(harScenario.vars || {})) {
			const created = (harScenario.var_created_by || {})[v];
			if (typeof value === "string" && !created) {
				names.set(value, v);
				vars[v] = value;
				if ((harScenario.var_doctypes || {})[v])
					varDoctypes[v] = harScenario.var_doctypes[v];
			}
		}
	}
	for (const st of steps) {
		const doc = st.action === "navigate" && docFromPath(st.path);
		if (!doc || names.has(doc.name)) continue;
		let v = doc.slug.replace(/-/g, "_");
		for (let i = 2; vars[v] !== undefined; i++) v = `${doc.slug.replace(/-/g, "_")}_${i}`;
		vars[v] = doc.name;
		names.set(doc.name, v);
	}
	const templated = steps.map((st) => templatize(st, names, new Map(), Date.now()));

	return {
		description: `Recorder: ${rec.title || "untitled"}`,
		base_url: origin || (harScenario && harScenario.base_url) || null,
		vars,
		var_doctypes: varDoctypes,
		viewport,
		warnings,
		steps: templated,
	};
}

module.exports = { isRecorderJson, fromRecorder };
