import {
	caseCountsOf,
	type ExperimentDetail,
	type ExperimentIdea,
} from "@graph-bench/contracts";
import { roundGradeLine } from "../records";

const plural = (count: number, noun: string) =>
	`${count} ${noun}${count === 1 ? "" : "s"}`;

/** The Overview in text (ideas-and-judge#1265): each idea, what was found, who judged it and its cases' counts. */
export function ideaLines(
	detail: ExperimentDetail,
	ideas: ExperimentIdea[],
	originals: ExperimentIdea[],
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
			...(idea.judged ? [idea.judged] : []),
			...(idea.standing && missing.length
				? [`not filed: ${missing.map((peer) => peer.name).join(", ")}`]
				: []),
		];
		const cases = idea.cases.map((each) => {
			const counts = caseCountsOf(each).map((count) =>
				roundGradeLine(count).replace("grades: ", ""),
			);
			return `v:${each.variant}${counts.length ? ` (${counts.join("; ")})` : ""}`;
		});
		return {
			at: idea.at,
			lines: [
				`  ${timeOf(idea.at)}  ${idea.standing ?? idea.status}  ${idea.why ?? `v:${idea.cases[0]?.variant}`}`,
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
							`      the person: "${idea.words.words}"${idea.proposed ? `, the agent proposed ${idea.proposed}` : ""}`,
						]
					: []),
				`      cases: ${cases.join(", ")}`,
			],
		};
	});
	const steering = detail.personWords
		.filter((each) => each.on === "answer" && each.asked === undefined)
		.map((each) => ({
			at: each.at,
			lines: [`  ${timeOf(each.at)}  the person: "${each.words}"`],
		}));
	const newestFirst = [...entries, ...steering].sort((a, b) =>
		a.at < b.at ? 1 : a.at > b.at ? -1 : 0,
	);
	// what waits on the person comes first, whatever its time
	const isWaiting = (entry: { lines: string[] }) =>
		entry.lines[0]?.includes("  your call  ") === true;
	const originalLines = originals.length
		? [
				`original context: sent on ${plural(originals.length, "recorded call")}`,
				...originals.map(
					(original) =>
						`  ${timeOf(original.at)}  v:${original.cases[0]?.variant}${original.standing && original.standing !== "baseline" ? `  ${original.standing}` : ""}${original.found ? `  "${original.found}"` : ""}`,
				),
			]
		: [];
	const ideaBlock = ideas.length
		? [
				`ideas: ${ideas.length}`,
				...newestFirst.filter(isWaiting).flatMap((entry) => entry.lines),
				...newestFirst
					.filter((entry) => !isWaiting(entry))
					.flatMap((entry) => entry.lines),
			]
		: [];
	// an original's verdict that waits for the person stops sends like an idea's: it comes first
	return originals.some((original) => original.standing === "your call")
		? [...originalLines, ...ideaBlock]
		: [...ideaBlock, ...originalLines];
}
