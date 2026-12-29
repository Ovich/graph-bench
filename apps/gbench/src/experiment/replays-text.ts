// What a line says of its replays: how far they are, and what they cost, every one asked and not sent named.
import { replayCountText } from "@graph-bench/contracts";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";

export interface ReplaysDone {
	cost: number;
	sent: number;
	/** The replays asked of the versions this line sent to, and those an earlier line kept. */
	of: number;
	before: number;
	reused: number;
	/** The replays the version's own code failed: they count. */
	crashed: { id: string; why: string }[];
	/** Those that never came back, and count for nothing: why, and what to put right first when it is a key. */
	lost: { why: string; putRight?: string }[];
	/** Model calls that never answered (refused by the API, the run cut): not billed, counted $0 (T48). */
	unanswered: number;
}

/** Those in, and those still to come: lost ones come no more. */
export const replaysInOf = (done: ReplaysDone) => {
	const isIn = done.before + done.reused + done.sent;
	return { isIn, toGo: done.of - isIn - done.lost.length };
};

/**
 * `12 of 24 replays in, about 4 min left`, or `0 of 6 new replays in (36 kept)` where some were in before this line: the
 * time left as the one source tells it (T150), from the records' times.
 */
export function progressText(done: ReplaysDone, paceWords: string): string {
	const { before, reused, of } = done;
	return `${replayCountText(replaysInOf(done).isIn, of, before + reused, " in")}${paceWords}`;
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
		...(lost[0] ? [`${lost.length} never came back: ${lost[0].why}`] : []),
	];
	return `${moneyText(cost)} for ${of > sent ? `${sent} of ${plural(of, "replay")}` : plural(sent, "replay")}${unsent.length ? `: ${unsent.join(", ")}` : ""}${unanswered ? `; ${plural(unanswered, "model call")} never answered (refused by the API, or the run cut): not billed, $0` : ""}`;
};

export const crashedText = (crashed: readonly { id: string; why: string }[]) =>
	crashed.length
		? ` · ${crashed.length} failed, and count: ${[...new Set(crashed.map(({ why }) => why))].slice(0, 2).join("; ")}`
		: "";
