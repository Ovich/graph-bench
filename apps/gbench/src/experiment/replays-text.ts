// What a line says of its replays: how far they are, and what they cost, every one asked and not sent named.
import type { StageCount } from "@graph-bench/contracts";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";

/** What a line's replays cost and what came of them; how far they are in is the round's count (`replaysInOf`), never this. */
export interface ReplaysDone {
	cost: number;
	/** The cost line's own accounting: those this line sent, of those it asked, in from an earlier line, reused. */
	sent: number;
	of: number;
	before: number;
	reused: number;
	/** The replays the version's own code failed: they count. */
	crashed: { id: string; why: string }[];
	/** Those that count for nothing: the service, the connection, the time limit. */
	lost: string[];
	/** Model calls that never answered (refused by the API, the run cut): not billed, counted $0 (T48). */
	unanswered: number;
}

/** Those still to come of a count: lost ones come no more. */
export const toGoOf = ({ done, of }: StageCount, lost: number) =>
	of - done - lost;

/** `12 of 24 replays in, about 4 min left`: the round's count, the time left as the one source tells it (T150). */
export function progressText(
	{ done, of }: StageCount,
	paceWords: string,
): string {
	return `${done} of ${plural(of, "replay")} in${paceWords}`;
}

/** `$0.15 for 19 of 24 replays: 5 reused from other experiments`: every replay asked and not sent is named (T47). */
export const replaysText = ({
	cost,
	sent,
	of,
	before,
	reused,
	lost,
	unanswered,
}: ReplaysDone): string => {
	const unsent = [
		...(reused ? [`${reused} reused from other experiments`] : []),
		...(before ? [`${before} in from an earlier line`] : []),
		...(lost.length
			? [`${lost.length} lost, not by the version's doing: ${lost[0]}`]
			: []),
	];
	return `${moneyText(cost)} for ${of > sent ? `${sent} of ${plural(of, "replay")}` : plural(sent, "replay")}${unsent.length ? `: ${unsent.join(", ")}` : ""}${unanswered ? `; ${plural(unanswered, "model call")} never answered (refused by the API, or the run cut): not billed, $0` : ""}`;
};
