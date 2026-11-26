// Write report.json and a self-contained report.html for a run.
"use strict";

const fs = require("fs");
const path = require("path");

const esc = (s) =>
	String(s == null ? "" : s)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");

function row(r) {
	const details = [];
	if (r.note) details.push(`<div class="note">${esc(r.note)}</div>`);
	for (const f of r.fails) details.push(`<div class="fail-msg">${esc(f)}</div>`);
	for (const m of r.ui_messages || []) details.push(`<div class="note">Dialog: ${esc(m)}</div>`);
	for (const e of r.js_errors || []) details.push(`<div class="note">JS error: ${esc(e)}</div>`);
	if (r.response) {
		const body = JSON.stringify(r.response, null, 2).slice(0, 4000);
		details.push(`<details><summary>Response</summary><pre>${esc(body)}</pre></details>`);
	}
	if (r.screenshot) {
		details.push(
			`<details><summary>Screenshot</summary><a href="${esc(r.screenshot)}">` +
				`<img src="${esc(r.screenshot)}" alt="Step ${r.n} screenshot"></a></details>`
		);
	}
	return `<tr class="${r.status}">
<td>${r.n}</td><td><span class="badge">${r.status}</span></td>
<td><code>${esc(r.label)}</code>${details.join("")}</td>
<td>${r.http_status || ""}</td><td>${r.ms != null ? r.ms + " ms" : ""}</td></tr>`;
}

function html(report) {
	const ok = report.failed === 0;
	return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>HAR test report</title>
<style>
:root{--bg:#fff;--fg:#1f2328;--muted:#656d76;--line:#d0d7de;--pass:#1a7f37;--fail:#cf222e;--skip:#9a6700}
@media (prefers-color-scheme:dark){:root{--bg:#0d1117;--fg:#e6edf3;--muted:#8d96a0;--line:#30363d;
--pass:#3fb950;--fail:#f85149;--skip:#d29922}}
body{background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,sans-serif;margin:0;padding:24px 16px}
main{max-width:1100px;margin:auto}h1{font-size:20px;margin:0 0 4px}
.meta{color:var(--muted);margin-bottom:16px}.sum{font-size:16px;margin-bottom:16px}
.sum b.ok{color:var(--pass)}.sum b.bad{color:var(--fail)}
table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid var(--line);padding:8px;
text-align:left;vertical-align:top}th{color:var(--muted);font-weight:600}
.badge{font-size:12px;font-weight:600;text-transform:uppercase}
.pass .badge{color:var(--pass)}.fail .badge{color:var(--fail)}.skipped .badge{color:var(--skip)}
.fail-msg{color:var(--fail);margin-top:4px}.note{color:var(--muted);margin-top:4px}
code{word-break:break-all}pre{white-space:pre-wrap;font-size:12px;max-height:320px;overflow:auto}
img{max-width:100%;border:1px solid var(--line);margin-top:6px}
.wrap{overflow-x:auto}
</style></head><body><main>
<h1>${esc(report.scenario)}</h1>
<div class="meta">${esc(report.base_url)} · ${esc(report.started)} · vars ${esc(
		JSON.stringify(report.vars)
	)}</div>
<div class="sum"><b class="${ok ? "ok" : "bad"}">${ok ? "PASSED" : "FAILED"}</b> —
${report.passed} passed, ${report.failed} failed, ${report.skipped} skipped</div>
<div class="wrap"><table><thead><tr><th>#</th><th>Result</th><th>Step</th><th>HTTP</th><th>Time</th>
</tr></thead><tbody>${report.steps.map(row).join("")}</tbody></table></div>
</main></body></html>`;
}

function writeReport(outDir, report) {
	fs.writeFileSync(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));
	fs.writeFileSync(path.join(outDir, "report.html"), html(report));
}

module.exports = { writeReport };
