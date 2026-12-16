import {
	awaitsHuman,
	caseCountsOf,
	type ExperimentDetail,
	type ExperimentIdea,
	type IdeaCase,
	type IdeaStanding,
} from "@graph-bench/contracts";
import { moneyText } from "../lib/money-text";
import { firstOf, plural } from "../lib/plural";
import { roundGradeLine } from "../records";

/** What cases were graded, in words: each grader's count on each check, as an idea's case and the original context say it. */
const countsWordsOf = (rounds: Pick<IdeaCase, "rounds">): string[] =>
	caseCountsOf(rounds).map((count) =>
		roundGradeLine(count).replace("grades: ", ""),
	);

/** Where a version stands, where its stored word is not the one printed. */
const STANDING: Record<string, string | undefined> = {
	"no verdict yet": "unjudged",
	next: "continue",
	"to confirm": "keep, waits for the human's yes",
};

/** What their sends cost: with the original's, it is the experiment's spend. */
const costOf = (ideas: ExperimentIdea[]): string =>
	moneyText(
		ideas
			.flatMap(({ cases }) => cases.flatMap(({ rounds }) => rounds))
			.reduce((sum, round) => sum + (round.cost ?? 0), 0),
	);

/** The Overview in text (ideas-and-judge#1265): each idea, what was found, who judged it and its cases' counts. */
export function ideaLines(
	detail: ExperimentDetail,
	ideas: ExperimentIdea[],
	originals: ExperimentIdea[],
	hasMarks = true,
	isWhole = false,
): string[] {
	const timeOf = (at: string) => new Date(at).toTimeString().slice(0, 5);
	const entries = ideas.map((idea) => {
		const peers = detail.reader ? [] : detail.mandate.peers;
		const missing = peers.filter(
			(peer) =>
				!idea.cases.some((each) =>
					each.rounds.some((round) =>
						round.peersFiled?.some(
							(filed) => filed.name === peer.name && filed.filed,
						),
					),
				),
		);
		const notes = [
			...(idea.standing && missing.length
				? [`not filed: ${missing.map((peer) => peer.name).join(", ")}`]
				: []),
		];
		const cases = idea.cases.map((each) => {
			const counts = hasMarks ? countsWordsOf(each) : [];
			return `v:${each.variant}${counts.length ? ` (${counts.join("; ")})` : ""}`;
		});
		return {
			at: idea.at,
			waiting: awaitsHuman(idea),
			lines: [
				`  ${timeOf(idea.at)}  ${STANDING[idea.standing ?? idea.status ?? ""] ?? idea.standing ?? idea.status}  ${idea.why ?? `v:${idea.cases[0]?.variant}`}`,
				...(idea.found
					? [
							`      ${idea.found}${notes.length ? `  (${notes.join("; ")})` : ""}`,
						]
					: []),
				...(idea.proposed && !idea.words
					? [`      the agent proposes ${idea.proposed}`]
					: []),
				...(idea.nextMove ? [`      then: ${idea.nextMove}`] : []),
				...(idea.words
					? [
							`      the human: "${idea.words.words}"${idea.proposed ? `, the agent proposed ${idea.proposed}` : ""}`,
						]
					: []),
				`      cases: ${(isWhole ? cases : firstOf(cases)).join(", ")}`,
			],
		};
	});
	const steering = detail.humanWords
		.filter((each) => each.on === "answer" && each.asked === undefined)
		.map((each) => ({
			at: each.at,
			waiting: false,
			lines: [`  ${timeOf(each.at)}  the human: "${each.words}"`],
		}));
	const newestFirst = [...entries, ...steering].sort((a, b) =>
		a.at < b.at ? 1 : a.at > b.at ? -1 : 0,
	);
	// what waits for the human comes first, whatever its time
	const originalCounts = countsWordsOf({
		rounds: originals.flatMap((original) =>
			original.cases.flatMap((each) => each.rounds),
		),
	});
	const originalLines = originals.length
		? [
				`original: sent on ${plural(originals.length, "recorded call")}  ${costOf(originals)}${originalCounts.length ? ` · ${originalCounts.join("; ")}` : ""}`,
				...originals.map(
					(original) =>
						`  ${timeOf(original.at)}  v:${original.cases[0]?.variant}${original.standing && original.standing !== "baseline" ? `  ${original.standing}` : ""}${original.found ? `  "${original.found}"` : ""}`,
				),
			]
		: [];
	const ideaBlock = ideas.length
		? [
				`sent: ${plural(ideas.length, "version")}  ${costOf(ideas)}`,
				...newestFirst
					.filter((entry) => entry.waiting)
					.flatMap((entry) => entry.lines),
				...newestFirst
					.filter((entry) => !entry.waiting)
					.flatMap((entry) => entry.lines),
			]
		: [];
	// an original's verdict that waits for the human stops sends like an idea's: it comes first
	return originals.some(awaitsHuman)
		? [...originalLines, ...ideaBlock]
		: [...ideaBlock, ...originalLines];
}
