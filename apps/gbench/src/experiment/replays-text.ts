// What a line says of its replays: how far they are, and what they cost, every one asked and not sent named.
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";

export interface ReplaysDone {
	cost: number;
	sent: number;
	/** The replays asked of the versions this line sent to, as a dry run counts them, and those an earlier line kept. */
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

/** `12 of 24 replays in, about 4 min left`: the time left as the replays sent so far took, side by side. */
export function progressText(done: ReplaysDone, startedAt: number): string {
	const isIn = done.before + done.reused + done.sent;
	const leftMs =
		((Date.now() - startedAt) / done.sent) *
		(done.of - isIn - done.lost.length);
	const left = done.sent ? timeLeftWords(leftMs) : "";
	return `${isIn} of ${plural(done.of, "replay")} in${left}`;
}

/** `, about 4 min left`, `, under a minute left`: the CLI's progress and the stage both say it so. */
export const timeLeftWords = (leftMs: number): string =>
	leftMs < 60_000
		? ", under a minute left"
		: `, about ${Math.round(leftMs / 60_000)} min left`;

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
