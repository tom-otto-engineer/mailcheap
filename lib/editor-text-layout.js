import { Extension } from "@tiptap/core";

// Centered paragraphs and headings, and labels: a small gray line of text above a story, like "Sponsored" or
// "Top jobs". Both are attributes the cleaners keep (lib/clean-html.js) and the archive and emails style.
export const TextLayout = Extension.create({
	name: "textLayout",
	addGlobalAttributes() {
		return [
			{
				types: ["paragraph", "heading"],
				attributes: {
					textAlign: {
						default: null,
						parseHTML: (element) => (element.getAttribute("data-align") === "center" ? "center" : null),
						renderHTML: ({ textAlign }) => (textAlign === "center" ? { "data-align": "center" } : {}),
					},
				},
			},
			{
				types: ["paragraph"],
				attributes: {
					isLabel: {
						default: false,
						parseHTML: (element) => element.hasAttribute("data-label"),
						renderHTML: ({ isLabel }) => (isLabel ? { "data-label": "" } : {}),
					},
				},
			},
		];
	},
	addCommands() {
		return {
			toggleCenter:
				() =>
				({ editor, commands }) => {
					const textAlign = isCentered(editor) ? null : "center";
					return ["paragraph", "heading"].map((type) => commands.updateAttributes(type, { textAlign })).some(Boolean);
				},
			setLabel:
				() =>
				({ chain }) =>
					chain().setParagraph().updateAttributes("paragraph", { isLabel: true }).run(),
		};
	},
});

export function isCentered(editor) {
	return editor.isActive({ textAlign: "center" });
}
