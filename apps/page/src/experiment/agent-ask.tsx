// The one way the page helps something start: a plain sentence for the person to give their agent, copied. The page
// itself starts nothing (node-replay#D14, runs-cases-waves#D28).
import { useState } from "react";
import { copyText } from "../lib/json-viewer";

const SAID = {
	copied: "copied",
	refused: "the browser refused the clipboard",
};

/** A link that copies `text`, and says whether it did. */
export function CopyLink(props: {
	component: string;
	name: string;
	title: string;
	text: string;
}) {
	const { text } = props;
	const [said, setSaid] = useState<{ of: string; how: keyof typeof SAID }>();
	return (
		<span className="agent-ask" data-component={props.component}>
			<button
				type="button"
				className="xp-link"
				title={props.title}
				onClick={async () => {
					const isCopied = await copyText(text);
					setSaid({ of: text, how: isCopied ? "copied" : "refused" });
				}}
			>
				{props.name}
			</button>
			<span role="status">{said?.of === text ? SAID[said.how] : ""}</span>
		</span>
	);
}

export const CopyForAgent = ({ sentence }: { sentence: string }) => (
	<CopyLink
		component="CopyForAgent"
		name="copy for your agent"
		title={sentence}
		text={sentence}
	/>
);
