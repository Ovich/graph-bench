// The one way the page helps something start: a plain sentence for the person to give their agent, copied. The page
// itself starts nothing (node-replay#D14, runs-cases-waves#D28).
import { useState } from "react";
import { copyText } from "../lib/json-viewer";

const SAID = {
	copied: "copied",
	refused: "the browser refused the clipboard",
};

export function CopyForAgent({ sentence }: { sentence: string }) {
	const [said, setSaid] = useState<{ of: string; how: keyof typeof SAID }>();
	return (
		<span className="agent-ask" data-component="CopyForAgent">
			<button
				type="button"
				className="xp-link"
				title={sentence}
				onClick={async () => {
					const isCopied = await copyText(sentence);
					setSaid({ of: sentence, how: isCopied ? "copied" : "refused" });
				}}
			>
				copy for your agent
			</button>
			<span role="status">{said?.of === sentence ? SAID[said.how] : ""}</span>
		</span>
	);
}
