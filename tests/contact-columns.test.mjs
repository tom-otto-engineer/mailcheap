import assert from "node:assert/strict";
import test from "node:test";
import { getColumnOptions, readContactColumns, toColumnsCookie } from "../lib/contact-columns.js";

const fields = [
	{ key: "tier", label: "Tier", type: "text" },
	{ key: "company", label: "Company", type: "text" },
];

test("the cookie's columns that still exist, in the menu's order", () => {
	assert.deepEqual(
		readContactColumns("field:company,gone,source,field:deleted", fields).map((column) => column.id),
		["source", "field:company"]
	);
	assert.deepEqual(readContactColumns("", fields), []);
	assert.deepEqual(readContactColumns(undefined, fields), []);
});

test("the menu lists the source, then the account's fields", () => {
	assert.deepEqual(
		getColumnOptions(fields).map((option) => option.label),
		["Source", "Tier", "Company"]
	);
});

test("at most four columns", () => {
	const many = Array.from({ length: 6 }, (_, index) => ({ key: `f${index}`, label: `F${index}`, type: "text" }));
	const ids = getColumnOptions(many).map((option) => option.id);
	assert.equal(readContactColumns(ids.join(","), many).length, 4);
	assert.equal(toColumnsCookie(ids).split(",").length, 4);
});
