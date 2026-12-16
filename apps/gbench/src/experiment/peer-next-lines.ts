// A peer's `next:` lines (experiments#D18, #D26, D35; v3-F1, F2; fixes#D9): the one rule `show --by` and `verdict --by` share.
import type { VerbAnswer } from "@graph-bench/contracts";
import type { ExperimentContext } from "./experiment-rounds";

/** The lines a peer may follow without reading another's verdict: a `show` (given its `--by`), the experiments' list. */
const PEER_SAFE_LINES = ["gbench experiment --list"];

/**
 * Every `next:` line keeps the peer blind: a `show` line carries `--by <peer>`, the experiments' list stays, any
 * other line is dropped. A read of a variant the peer has not filed on says how to file, the variant filled, as a
 * hint, never a `next:` with a placeholder (D35).
 */
export function peerNextLines(
	context: ExperimentContext,
	answer: VerbAnswer,
	peer: string,
	{ fileHint, about }: { fileHint: boolean; about?: string },
): VerbAnswer {
	const byPeer = `--by ${peer}`;
	const next = answer.next.flatMap((line) =>
		PEER_SAFE_LINES.includes(line)
			? [line]
			: !line.startsWith("gbench show ")
				? []
				: line.includes(byPeer)
					? [line]
					: [`${line} ${byPeer}`],
	);
	const variant = /^v:([^/]+)$/.exec(about ?? "")?.[1];
	const filed =
		variant !== undefined &&
		context.records.verdicts
			.ofVariant(variant)
			.some(
				(verdict) => typeof verdict.by === "object" && verdict.by.peer === peer,
			);
	const hint = `hint: once you have read it: gbench decide v:${variant ?? "<variant>"} continue|keep|drop '<what holds>' ${byPeer}`;
	return {
		...answer,
		next,
		...(fileHint && !filed ? { text: `${answer.text}\n${hint}` } : {}),
	};
}
