// The one way the page helps something start: a plain sentence for the person to give their agent, copied. The page
// itself starts nothing (node-replay#D14, runs-cases-waves#D28).
import type { PartlyJudged, UntriedCase } from "@graph-bench/contracts";
import { useState } from "react";
import { countOf } from "../lib/amount-words";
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

/** `Run v1 on the 6 cases the original is already judged on, and judge them: gbench://shop/exp:7/v1`; its replays there and
 * no more to try, `Judge v1's replays on 2 cases: …`. */
export function restAskOf(
	{ version, address }: { version: string; address: string },
	untried: readonly UntriedCase[],
	partly: PartlyJudged | undefined,
): string | undefined {
	const ready = untried.filter(({ original }) => original === "judged").length;
	const what = ready
		? `Run ${version} on the ${countOf(ready, "case")} the original is already judged on, and judge ${ready === 1 ? "it" : "them"}`
		: untried.length
			? `Run ${version} on the ${countOf(untried.length, "case")} not tried yet, and judge ${untried.length === 1 ? "it" : "them"}`
			: partly?.unjudged
				? `Judge ${version}'s replays on ${countOf(partly.unjudged, "case")}`
				: undefined;
	return what && `${what}: ${address}`;
}
