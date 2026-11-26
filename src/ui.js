// Execute Chrome Recorder style UI steps (click, change, press, ...) with Playwright.
"use strict";

const FIND_TIMEOUT = 15000;

// One Recorder selector chain -> candidate Playwright locators (best guesses first).
function chainLocators(page, chain) {
	let scopes = [page];
	for (const part of chain) {
		const next = [];
		for (const scope of scopes) {
			if (part.startsWith("aria/")) {
				const m = part.slice(5).match(/^(.*?)(?:\[role="([^"]+)"\])?$/);
				const name = m[1];
				if (m[2]) next.push(scope.getByRole(m[2], { name, exact: true }));
				next.push(scope.getByLabel(name, { exact: true }));
				next.push(scope.getByRole("button", { name, exact: true }));
				next.push(scope.getByText(name, { exact: true }));
			} else if (part.startsWith("xpath/")) {
				next.push(scope.locator(`xpath=${part.slice(6)}`));
			} else if (part.startsWith("pierce/")) {
				next.push(scope.locator(part.slice(7))); // Playwright CSS already pierces shadow DOM
			} else if (part.startsWith("text/")) {
				next.push(scope.getByText(part.slice(5)));
			} else {
				next.push(scope.locator(part));
			}
		}
		scopes = next;
	}
	return scopes;
}

// The first selector alternative that finds a visible element (or any element if !visible).
async function findTarget(page, selectors, { visible = true, timeout = FIND_TIMEOUT } = {}) {
	const candidates = selectors.flatMap((chain) => chainLocators(page, chain));
	const deadline = Date.now() + timeout;
	while (Date.now() < deadline) {
		for (const c of candidates) {
			const l = c.first();
			const ok = visible
				? await l.isVisible().catch(() => false)
				: (await l.count().catch(() => 0)) > 0;
			if (ok) return l;
		}
		await page.waitForTimeout(250);
	}
	const shown = selectors
		.map((c) => c.join(" >> "))
		.slice(0, 3)
		.join(" | ");
	throw new Error(`element not found within ${timeout / 1000}s: ${shown}`);
}

async function change(locator, value) {
	const tag = await locator.evaluate((el) => el.tagName.toLowerCase());
	if (tag === "select") {
		await locator.selectOption(String(value));
	} else {
		await locator.fill(String(value));
		// Frappe validates/fetches on change, which normally fires when the field loses focus.
		await locator.dispatchEvent("change").catch(() => {});
	}
}

async function runUi(page, base, step) {
	switch (step.action) {
		case "navigate":
			await page.goto(base + step.path, { waitUntil: "domcontentloaded" });
			if (new URL(page.url()).pathname.startsWith("/login")) {
				throw new Error("redirected to /login - the session is not logged in");
			}
			return;
		case "click":
			return (await findTarget(page, step.selectors)).click({
				button: step.button || "left",
			});
		case "doubleClick":
			return (await findTarget(page, step.selectors)).dblclick();
		case "hover":
			return (await findTarget(page, step.selectors)).hover();
		case "change":
			return change(await findTarget(page, step.selectors), step.value);
		case "press":
			return page.keyboard.press(step.key);
		case "scroll":
			if (step.selectors) {
				const l = await findTarget(page, step.selectors);
				return l.evaluate((el, d) => el.scrollBy(d.x, d.y), { x: step.x, y: step.y });
			}
			return page.evaluate((d) => window.scrollBy(d.x, d.y), { x: step.x, y: step.y });
		case "waitForElement":
			if (step.visible === false) {
				const deadline = Date.now() + FIND_TIMEOUT * 2;
				const sel = step.selectors.flatMap((c) => chainLocators(page, c));
				while (Date.now() < deadline) {
					const shown = await Promise.all(
						sel.map((l) =>
							l
								.first()
								.isVisible()
								.catch(() => false)
						)
					);
					if (!shown.some(Boolean)) return;
					await page.waitForTimeout(250);
				}
				throw new Error("element did not disappear");
			}
			await findTarget(page, step.selectors, { timeout: FIND_TIMEOUT * 2 });
			return;
		case "waitForExpression":
			await page.waitForFunction(step.expression, null, { timeout: FIND_TIMEOUT * 2 });
			return;
		default:
			throw new Error(`unsupported UI action ${step.action}`);
	}
}

function uiLabel(step) {
	// Prefer the human-readable alternative (ARIA name or text) for the report.
	const sels = step.selectors || [];
	const best = sels.find((c) => /^(aria|text)\//.test(c[c.length - 1])) || sels[0];
	const target = best ? ` ${best.join(" >> ")}` : "";
	if (step.action === "navigate") return `open ${step.path}`;
	if (step.action === "change") return `type "${step.value}" into${target}`;
	if (step.action === "press") return `press ${step.key}`;
	return `${step.action}${target}`;
}

module.exports = { runUi, findTarget, uiLabel };
