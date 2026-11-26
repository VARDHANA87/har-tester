// Compare a live response against the expectations recorded in a scenario step.
"use strict";

function responseText(body) {
	if (!body) return "";
	const parts = [];
	if (body.exception) parts.push(String(body.exception));
	if (body._server_messages) {
		try {
			for (const m of JSON.parse(body._server_messages)) {
				try {
					const o = JSON.parse(m);
					parts.push(String(o.message || o));
				} catch (e) {
					parts.push(String(m));
				}
			}
		} catch (e) {
			parts.push(String(body._server_messages));
		}
	}
	return parts.join("\n").replace(/<[^>]+>/g, "");
}

// True when every key in `want` is present in `got` with an equal value (recursively).
function partialMatch(got, want) {
	if (want === null || typeof want !== "object") return got === want;
	if (got === null || typeof got !== "object") return false;
	return Object.entries(want).every(([k, v]) => partialMatch(got[k], v));
}

// Returns a list of human-readable failures; empty means the step passed.
function check(expect, res) {
	const fails = [];
	if (!expect) return fails;
	const body = res.body || {};
	if (expect.status !== undefined && res.status !== expect.status) {
		const why = body.exc_type ? ` (${body.exc_type}: ${shortError(body)})` : "";
		fails.push(`HTTP ${res.status}, expected ${expect.status}${why}`);
	}
	if (expect.exc_type !== undefined && (body.exc_type || null) !== expect.exc_type) {
		fails.push(`exc_type ${body.exc_type || "none"}, expected ${expect.exc_type}`);
	}
	if (expect.message_contains) {
		const text = responseText(body);
		if (!text.includes(expect.message_contains)) {
			fails.push(`error message did not contain "${expect.message_contains}"`);
		}
	}
	if (expect.docstatus !== undefined) {
		const doc = body.docs && body.docs[0];
		const ds = doc ? doc.docstatus : undefined;
		if (ds !== expect.docstatus) fails.push(`docstatus ${ds}, expected ${expect.docstatus}`);
	}
	if (expect.match !== undefined && !partialMatch(body, expect.match)) {
		fails.push(`response did not match ${JSON.stringify(expect.match)}`);
	}
	return fails;
}

function shortError(body) {
	return responseText(body)
		.split("\n")
		.pop()
		.replace(/^[\w.]+:\s*/, "")
		.slice(0, 200);
}

module.exports = { check, partialMatch, responseText };
