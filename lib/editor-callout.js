import { Node } from "@tiptap/core";

// A box around any blocks: gray, or a white card with a thin border. It renders the
// archive's markup, so the editor shows it exactly as readers will.
export const Callout = Node.create({
	name: "callout",
	group: "block",
	content: "block+",
	defining: true,
	addAttributes() {
		return {
			variant: {
				default: null,
				parseHTML: (element) => (element.getAttribute("data-callout") === "card" ? "card" : null),
				renderHTML: () => ({}),
			},
		};
	},
	parseHTML() {
		return [{ tag: "div[data-callout]" }];
	},
	renderHTML({ node }) {
		return ["div", { "data-callout": node.attrs.variant === "card" ? "card" : "" }, 0];
	},
});
