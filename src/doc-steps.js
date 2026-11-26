// Steps whose requests carry whole documents.
//
// * New documents: the desk saves them under a temporary "new-..." name and the server picks
//   the real one. We store the entered fields, recreate the document at run time and capture
//   the name the server assigns into a variable that later steps use.
// * Calls that post an existing document (form buttons via run_doc_method, frappe.client.save /
//   submit, custom methods): the recorded copy has a stale `modified`, so we store only what the
//   user changed and rebuild the parameter from the live document at run time.
"use strict";

const { diffDoc, isSystem } = require("./diff");

function isNewDoc(doc) {
	return !!(doc && (doc.__islocal || /^new-/.test(String(doc.name || ""))));
}

function isDocLike(v) {
	return (
		!!v &&
		typeof v === "object" &&
		!Array.isArray(v) &&
		typeof v.doctype === "string" &&
		typeof v.name === "string"
	);
}

// The fields a user entered on a new document, without system fields or temporary names.
function newDocBody(doc) {
	const out = { doctype: doc.doctype };
	for (const [k, v] of Object.entries(doc)) {
		if (isSystem(k)) continue;
		if (Array.isArray(v)) {
			out[k] = v.map((row) => {
				if (!row || typeof row !== "object") return row;
				const r = { doctype: row.doctype };
				for (const [rk, rv] of Object.entries(row)) if (!isSystem(rk)) r[rk] = rv;
				return r;
			});
		} else {
			out[k] = v;
		}
	}
	return out;
}

// Name of a document the server returned (savedocs -> docs[0], frappe.client.* -> message).
function returnedName(body) {
	if (!body) return null;
	if (Array.isArray(body.docs) && body.docs[0] && body.docs[0].name) return body.docs[0];
	if (body.message && typeof body.message === "object" && body.message.name) return body.message;
	return null;
}

// Pull existing documents out of a call's params so they can be rebuilt from the live copy.
function extractLiveDocs(params, docs) {
	const live = {};
	const rest = {};
	for (const [k, v] of Object.entries(params)) {
		if (isDocLike(v) && !isNewDoc(v)) {
			const prev = docs.get(`${v.doctype}::${v.name}`);
			live[k] = { doctype: v.doctype, name: v.name, ...diffDoc(v, prev) };
		} else {
			rest[k] = v;
		}
	}
	return { live, rest };
}

module.exports = { isNewDoc, isDocLike, newDocBody, returnedName, extractLiveDocs };
