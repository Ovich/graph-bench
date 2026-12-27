// A Markdown text formatted. It loads nothing and leads nowhere: raw HTML stands as the text it is, a link and an image as
// their words and their address.
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import type { ReactNode } from "react";
import Markdown, { type Options } from "react-markdown";
import "./markdown-text.css";

/** GitHub's Markdown (tables, struck words, task lists) read, as `remark-gfm` does; without that package's writing of it,
 * which weighs 7 kB gzipped on the page. */
const readGithubs: NonNullable<Options["remarkPlugins"]>[number] = function () {
	const parsing = this.data() as Record<string, unknown>;
	parsing.micromarkExtensions = [gfm()];
	parsing.fromMarkdownExtensions = [gfmFromMarkdown()];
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

export const MarkdownText = (props: { text: string }) => (
	<div className="xd-markdown" data-component="MarkdownText">
		<Markdown
			remarkPlugins={[readGithubs]}
			// none is ever followed: each is shown as it is written
			urlTransform={(address) => address}
			components={{
				a: ({ children, href }) => (
					<WithAddress says={children} address={href} />
				),
				img: ({ alt, src }) => (
					<WithAddress says={alt} address={src as string | undefined} />
				),
			}}
		>
			{props.text}
		</Markdown>
	</div>
);
