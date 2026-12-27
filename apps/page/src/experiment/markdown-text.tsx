// A Markdown text formatted, once a text: the page is drawn again at each read of the experiment. It loads nothing and
// leads nowhere: raw HTML stands as the text it is, a link and an image as their words and their address.
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { memo, type ReactNode } from "react";
import Markdown, { type Options } from "react-markdown";
import "./markdown-text.css";

/** GitHub's Markdown (tables, struck words, task lists) read, as `remark-gfm` does; without that package's writing of it,
 * which weighs 7 kB gzipped on the page. */
const readGithubs: NonNullable<Options["remarkPlugins"]>[number] = function () {
	const parsing = this.data() as Record<string, unknown>;
	parsing.micromarkExtensions = [gfm(), { disable: { null: FOOTNOTES } }];
	parsing.fromMarkdownExtensions = [gfmFromMarkdown()];
};

/** Left as written: formatted, they move to the end under a heading the judges never read. */
const FOOTNOTES = [
	"gfmFootnoteCall",
	"gfmFootnoteDefinition",
	"gfmPotentialFootnoteCall",
];

/** Characters: two texts this long are formatted in under a second, and it grows with them. */
const LONGEST = 100_000;
/** Levels: past any real text's, long before the browser fails on them (some 1,700). */
const DEEPEST = 100;

type Nested = { children?: Nested[] };

const refuseDeep = () => (tree: Nested) => {
	let level = [tree];
	for (let depth = 0; level.length; depth++) {
		if (depth > DEEPEST) throw new Error(`over ${DEEPEST} levels`);
		level = level.flatMap(({ children = [] }) => children);
	}
};

/** What a link or an image says, then its address: once where that is what it says, none for a place in the same text. */
function WithAddress(props: { says: ReactNode; address: string | undefined }) {
	const { says, address = "" } = props;
	const isSaid =
		address.startsWith("#") ||
		["", "http://", "mailto:"].some((left) => address === `${left}${says}`);
	return (
		<span>
			{says}
			{!isSaid && (
				<>
					{" "}
					<span className="url">{address}</span>
				</>
			)}
		</span>
	);
}

/** The text's elements; undefined for one too long or too deep to format, or that the parser fails on. */
function formatted(text: string): ReactNode | undefined {
	if (text.length > LONGEST) return undefined;
	try {
		// called, not drawn: what it throws is caught here
		return Markdown({
			children: text,
			remarkPlugins: [readGithubs, refuseDeep],
			// none is ever followed: each is shown as it is written
			urlTransform: (address) => address,
			components: {
				a: ({ children, href }) => (
					<WithAddress says={children} address={href} />
				),
				img: ({ alt, src }) => (
					<WithAddress says={alt} address={src as string | undefined} />
				),
			},
		});
	} catch {
		return undefined;
	}
}

/** One that can't be formatted stands as written. */
export const MarkdownText = memo(({ text }: { text: string }) => {
	const drawn = formatted(text);
	return drawn === undefined ? (
		<pre className="xd-output">{text}</pre>
	) : (
		<div className="xd-markdown" data-component="MarkdownText">
			{drawn}
		</div>
	);
});
