// A result in words and figures: its one word, its mark, its figure, its interval; and the days and times beside them.
import {
	type CriterionVerdict,
	type OverviewVerdict,
	valueReachOf,
} from "@graph-bench/contracts";
import { digitsOf } from "./answer-words";

export type ResultTone = "ok" | "err" | "plain";

/** A result in one word and a mark, in colour once it is settled by today's rules; a question not judged yet says so. */
export function resultOf({
	standing,
	guardrail,
	olderRules,
}: Pick<OverviewVerdict, "standing" | "guardrail" | "olderRules">): {
	word: string;
	mark: string;
	tone: ResultTone;
} {
	if (standing === "not judged yet")
		return { word: "judging", mark: "·", tone: "plain" };
	if (standing === "tied") return { word: "same", mark: "=", tone: "plain" };
	const isWorse = standing === "worse" || guardrail === "breached";
	if (!isWorse && standing !== "better")
		return { word: "not clear", mark: "~", tone: "plain" };
	if (olderRules)
		return { word: isWorse ? "worse" : "better", mark: "~", tone: "plain" };
	return isWorse
		? { word: "worse", mark: "▼", tone: "err" }
		: { word: "better", mark: "▲", tone: "ok" };
}

/** A real minus sign, never a hyphen (GP1 GUI-7). */
const withMinus = (text: string) => text.replace(/^-/, "−");

/** `57 %` for a win rate, `+0.4` for a grade difference, `+0.25` for a pass rate's; "" before it is judged. */
export function figureOf(verdict: OverviewVerdict): string {
	if (verdict.winRate) return `${Math.round(verdict.winRate.value * 100)} %`;
	if (!verdict.difference) return "";
	const { value } = verdict.difference;
	return `${value > 0 ? "+" : ""}${withMinus(value.toFixed(digitsOf(verdict.grader)))}`;
}

/** `89 to 100 %`, `−0.65 to 0.05`; "" before it is judged. */
export function intervalWordsOf(verdict: OverviewVerdict): string {
	const interval = verdict.winRate ?? verdict.difference;
	if (!interval) return "";
	const [scale, digits] = verdict.winRate
		? [100, 0]
		: [1, digitsOf(verdict.grader)];
	const bound = (value: number) =>
		Number.isFinite(value) ? withMinus((value * scale).toFixed(digits)) : "?";
	return `${bound(interval.low)} to ${bound(interval.high)}${verdict.winRate ? " %" : ""}`;
}

/** A mark's tooltip: `kind · 47 %, interval 34 to 60 % · no clear difference`. */
export const toldOf = (verdict: OverviewVerdict): string =>
	[
		verdict.criterion,
		figureOf(verdict) &&
			`${figureOf(verdict)}, interval ${intervalWordsOf(verdict)}`,
		`${verdict.standing}${verdict.olderRules ? " by older rules" : ""}`,
	]
		.filter(Boolean)
		.join(" · ");

type Scaled = Pick<CriterionVerdict, "winRate" | "difference" | "grader">;

const within = (share: number) => Math.max(0, Math.min(100, share * 100));

/** Where a case's difference stands on the question's scale, 0 to 100, none of it at 50. */
export const placeOn = ({ winRate, grader }: Scaled, delta: number): number =>
	within((delta / (winRate ? 1 : valueReachOf(grader)) + 1) / 2);

/** Where the score and its interval stand on that scale; none before it is judged. */
export function placesOf(
	verdict: Scaled,
): { value: number; low: number; high: number } | undefined {
	const { winRate, difference } = verdict;
	const interval = winRate ?? difference;
	if (!interval) return undefined;
	const place = (value: number) =>
		winRate ? within(value) : placeOn(verdict, value);
	return {
		value: place(interval.value),
		low: place(interval.low),
		high: place(interval.high),
	};
}

/** `17 Dec`. */
const dayOf = (at: string): string =>
	new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** `19 Dec, 20:18`. */
export const dayTimeOf = (at: string): string =>
	`${dayOf(at)}, ${new Date(at).toLocaleTimeString("en-GB", {
		hour: "2-digit",
		minute: "2-digit",
	})}`;

/** `now`, `12 min`, `3 h`, `yesterday`, then the day. */
export function lastWordsOf(at: string, now: number): string {
	const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000));
	if (minutes < 1) return "now";
	if (minutes < 60) return `${minutes} min`;
	if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h`;
	if (minutes < 48 * 60) return "yesterday";
	return dayOf(at);
}
