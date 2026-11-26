// Field-level diff/patch for Frappe documents.
//
// A recorded savedocs request carries the whole document, including a stale `modified`
// timestamp, so replaying it verbatim fails with TimestampMismatchError. Instead we store only
// what the user changed (relative to the last server copy seen in the HAR) and, at replay
// time, apply those changes to a freshly loaded copy of the document.
"use strict";

const SYSTEM_FIELDS = new Set([
	"name",
	"owner",
	"creation",
	"modified",
	"modified_by",
	"docstatus",
	"idx",
	"doctype",
	"parent",
	"parenttype",
	"parentfield",
	"amended_from",
	"_user_tags",
	"_comments",
	"_assign",
	"_liked_by",
	"_seen",
]);

function isSystem(key) {
	return SYSTEM_FIELDS.has(key) || key.startsWith("__");
}

function isRowArray(v) {
	return Array.isArray(v) && v.every((r) => r && typeof r === "object" && !Array.isArray(r));
}

function same(a, b) {
	// The desk sends "" / null / 0 interchangeably for empty values.
	const empty = (x) => x === null || x === undefined || x === "";
	if (empty(a) && empty(b)) return true;
	if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
	return JSON.stringify(a) === JSON.stringify(b);
}

function stripRow(row) {
	const out = {};
	for (const [k, v] of Object.entries(row)) if (!isSystem(k)) out[k] = v;
	return out;
}

function diffRow(next, prev) {
	const set = {};
	for (const [k, v] of Object.entries(next)) {
		if (isSystem(k) || Array.isArray(v)) continue;
		if (!same(v, prev[k])) set[k] = v;
	}
	return set;
}

// Returns { set, tables } describing how `next` differs from `prev`.
function diffDoc(next, prev) {
	prev = prev || {};
	const set = {};
	const tables = {};
	for (const [k, v] of Object.entries(next)) {
		if (isSystem(k)) continue;
		if (isRowArray(v)) {
			const ops = diffTable(v, isRowArray(prev[k]) ? prev[k] : []);
			if (ops.length) tables[k] = ops;
		} else if (!Array.isArray(v) && !same(v, prev[k])) {
			set[k] = v;
		}
	}
	return { set, tables };
}

// Rows are matched by position, so a diff recorded on one document applies to another.
function diffTable(rows, prevRows) {
	const ops = [];
	rows.forEach((row, i) => {
		if (i < prevRows.length) {
			const s = diffRow(row, prevRows[i]);
			if (Object.keys(s).length) ops.push({ op: "update", idx: i + 1, set: s });
		} else {
			ops.push({ op: "add", doctype: row.doctype, row: stripRow(row) });
		}
	});
	if (prevRows.length > rows.length) ops.push({ op: "truncate", length: rows.length });
	return ops;
}

// Apply a { set, tables } diff to a live document (mutates and returns it).
function applyDiff(doc, diff) {
	Object.assign(doc, diff.set || {});
	for (const [field, ops] of Object.entries(diff.tables || {})) {
		const rows = Array.isArray(doc[field]) ? doc[field] : (doc[field] = []);
		for (const op of ops) {
			if (op.op === "update") {
				if (!rows[op.idx - 1]) throw new Error(`${field} has no row #${op.idx} to update`);
				Object.assign(rows[op.idx - 1], op.set);
			} else if (op.op === "add") {
				rows.push({
					...op.row,
					doctype: op.doctype || (rows[0] && rows[0].doctype),
					parentfield: field,
					idx: rows.length + 1,
					__islocal: 1,
					__unsaved: 1,
				});
			} else if (op.op === "truncate") {
				rows.length = op.length;
			}
		}
	}
	doc.__unsaved = 1;
	return doc;
}

module.exports = { diffDoc, applyDiff, isSystem };
