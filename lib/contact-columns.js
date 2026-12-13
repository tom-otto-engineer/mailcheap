// The contacts list's extra columns, picked from the table's Columns menu (MenuContactColumns), which saves them in
// this cookie: the page reads it to show the same columns next time. source: where they signed up. field:<key>: one of
// the account's contact fields, like a Tier field. A column whose field was deleted is left out.
export const CONTACT_COLUMNS_COOKIE = "contact-columns";
export const MAX_CONTACT_COLUMNS = 4;

const SOURCE_COLUMN = { id: "source", label: "Source" };

// The columns the list can add, in the menu's order: the source, then the account's fields.
export function getColumnOptions(fields = []) {
	return [SOURCE_COLUMN, ...fields.map((field) => ({ id: `field:${field.key}`, label: field.label, field }))];
}

// The cookie's columns that still exist, in the menu's order, at most MAX_CONTACT_COLUMNS.
export function readContactColumns(value, fields = []) {
	if (typeof value !== "string" || !value) return [];
	const picked = new Set(value.split(",").slice(0, 50));
	return getColumnOptions(fields)
		.filter((option) => picked.has(option.id))
		.slice(0, MAX_CONTACT_COLUMNS);
}

// The cookie's value for these column ids.
export function toColumnsCookie(ids) {
	return ids.slice(0, MAX_CONTACT_COLUMNS).join(",");
}
