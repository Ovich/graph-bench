// A peer's `next:` lines (experiments#D18, #D26, D35; v3-F1, F2): the one rule `show --by` and `verdict --by` share.
import type { VerbAnswer } from "@graph-bench/contracts";

/**
 * Every `next:` line keeps the peer blind: a `show` line carries `--by <peer>`, any other line is dropped. A read
 * also says how to file, as a hint, never a `next:` with a placeholder (D35).
 */
export function peerNextLines(
	answer: VerbAnswer,
	peer: string,
	{ fileHint }: { fileHint: boolean },
): VerbAnswer {
	const byPeer = `--by ${peer}`;
	const next = answer.next.flatMap((line) =>
		!line.startsWith("gbench show ")
			? []
			: line.includes(byPeer)
				? [line]
				: [`${line} ${byPeer}`],
	);
	const hint = `hint: once you have read it: gbench verdict v:<variant> keep|drop|next '<what holds>' ${byPeer}`;
	return {
		...answer,
		next,
		...(fileHint ? { text: `${answer.text}\n${hint}` } : {}),
	};
}
