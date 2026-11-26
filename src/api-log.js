// Watch the Frappe API calls a page makes, so UI steps can be checked against the server.
"use strict";

const isApi = (u) => /\/api\/(method|resource)\//.test(u);

function trackApi(page) {
	// Requests cut off by a page navigation never report finishing, so keep the requests
	// themselves and let each step start from a clean slate (see beginStep).
	const api = {
		pending: new Set(),
		log: [],
		step: 0,
		beginStep(n) {
			this.step = n;
			this.pending.clear();
		},
	};
	page.on("request", (req) => {
		if (isApi(req.url())) api.pending.add(req);
	});
	const done = (req) => api.pending.delete(req);
	page.on("requestfinished", done);
	page.on("requestfailed", done);
	page.on("response", (res) => {
		const req = res.request();
		if (!isApi(req.url())) return;
		const path = new URL(req.url()).pathname;
		const m = path.match(/^\/api\/method\/([\w.]+)/);
		const cmd = m ? m[1] : path;
		let action;
		if (cmd === "frappe.desk.form.save.savedocs") {
			try {
				action = new URLSearchParams(req.postData() || "").get("action") || "Save";
			} catch (e) {
				action = "Save";
			}
		}
		api.log.push({ cmd, action, status: res.status(), step: api.step });
	});
	return api;
}

// Wait until no Frappe API request has been in flight for a moment. (Not "network idle":
// socket.io long-polling keeps the network busy forever on many sites.)
async function apiIdle(page, api, max = 20000) {
	const end = Date.now() + max;
	let quietSince = null;
	while (Date.now() < end) {
		if (api.pending.size === 0) {
			quietSince = quietSince || Date.now();
			if (Date.now() - quietSince >= 400) return;
		} else {
			quietSince = null;
		}
		await page.waitForTimeout(100);
	}
}

// Every server action recorded in the HAR must have happened again, with the same result.
function verifyCalls(expected, log) {
	const fails = [];
	for (const e of expected) {
		const same = log.filter((l) => l.cmd === e.cmd && (!e.action || l.action === e.action));
		const what = `${e.cmd.split(".").pop()}${e.action ? ` (${e.action})` : ""}`;
		if (!same.length) fails.push(`${what} was never called (expected HTTP ${e.status})`);
		else if (!same.some((l) => l.status === e.status)) {
			const got = [...new Set(same.map((l) => l.status))].join(", ");
			fails.push(`${what} returned HTTP ${got}, expected ${e.status}`);
		}
	}
	return fails;
}

module.exports = { trackApi, apiIdle, verifyCalls };
