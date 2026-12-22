import Image from "@tiptap/extension-image";

// A picture placed left, center or right of the column (lib/clean-html.js IMAGE_ALIGNMENTS), and a link readers follow
// when they tap it. Centered ones carry no attribute, so issues written before alignment keep their markup.
export const ImageAligned = Image.extend({
	addAttributes() {
		return {
			...this.parent?.(),
			align: {
				default: "center",
				parseHTML: (element) => readAlign(element.getAttribute("data-align")),
				renderHTML: ({ align }) => (align === "center" ? {} : { "data-align": align }),
			},
			// On the <a> around the picture, not the picture itself.
			href: {
				default: null,
				parseHTML: (element) => readImageLink(element.closest("a")?.getAttribute("href")),
				renderHTML: () => ({}),
			},
		};
	},
	renderHTML(props) {
		const image = this.parent?.(props);
		const href = readImageLink(props.node.attrs.href);
		return href ? ["a", { href }, image] : image;
	},
});

function readAlign(value) {
	return value === "left" || value === "right" ? value : "center";
}

// Only web and mail links: the cleaners drop any other.
export function readImageLink(value) {
	const href = String(value ?? "").trim();
	return /^(https?:|mailto:)/i.test(href) ? href : null;
}
