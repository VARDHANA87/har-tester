// A Chrome DevTools Recorder export (same shape as "Export as JSON") of the WO Job Card flow.
// It includes a recorded login - with a password - that the tool must drop.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { ORIGIN } = require("./fixture");

function buildRecording() {
	return {
		title: "WO job card start-complete-submit",
		steps: [
			{
				type: "setViewport",
				width: 1280,
				height: 800,
				deviceScaleFactor: 1,
				isMobile: false,
				hasTouch: false,
				isLandscape: false,
			},
			{
				type: "navigate",
				url: `${ORIGIN}/login`,
				assertedEvents: [{ type: "navigation", url: `${ORIGIN}/login`, title: "Login" }],
			},
			{
				type: "click",
				target: "main",
				selectors: [["#login_email"]],
				offsetX: 10,
				offsetY: 10,
			},
			{
				type: "change",
				target: "main",
				selectors: [["#login_email"]],
				value: "someone@example.test",
			},
			{
				type: "change",
				target: "main",
				selectors: [["aria/Password"], ["#login_password"]],
				value: "Sup3r-Secret!",
			},
			{
				type: "click",
				target: "main",
				selectors: [["aria/Login"], [".btn-login"]],
				offsetX: 5,
				offsetY: 5,
				assertedEvents: [{ type: "navigation", url: `${ORIGIN}/app`, title: "Home" }],
			},
			{ type: "navigate", url: `${ORIGIN}/app/wo-job-card/JC-REC-9` },
			// First alternative is broken on purpose; the ARIA one must be used.
			{
				type: "click",
				target: "main",
				selectors: [["#page-old > button.gone"], ["aria/Start Job"]],
				offsetX: 4,
				offsetY: 4,
			},
			{
				type: "click",
				target: "main",
				selectors: [["xpath///button[text()='Complete Job']"]],
				offsetX: 4,
				offsetY: 4,
			},
			{
				type: "click",
				target: "main",
				selectors: [["aria/Submit"], ["button.btn-submit"]],
				offsetX: 4,
				offsetY: 4,
			},
			{
				type: "click",
				target: "main",
				selectors: [["aria/Actual Workstation"], ["#ws"]],
				offsetX: 4,
				offsetY: 4,
			},
			{
				type: "change",
				target: "main",
				selectors: [["aria/Actual Workstation"], ["#ws"]],
				value: "CPR",
			},
			{ type: "keyDown", target: "main", key: "Control" },
			{ type: "keyDown", target: "main", key: "s" },
			{ type: "keyUp", target: "main", key: "s" },
			{ type: "keyUp", target: "main", key: "Control" },
			{
				type: "click",
				target: "main",
				selectors: [["text/Submit"]],
				offsetX: 4,
				offsetY: 4,
			},
			{ type: "waitForElement", target: "main", selectors: [[".indicator-pill.submitted"]] },
		],
	};
}

function writeRecording() {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "har-tester-rec-"));
	const file = path.join(dir, "job_card.recording.json");
	fs.writeFileSync(file, JSON.stringify(buildRecording(), null, 2));
	return file;
}

module.exports = { buildRecording, writeRecording };
