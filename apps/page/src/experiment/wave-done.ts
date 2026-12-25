// What the head's line says once a version's wave is judged and nothing goes on: what it came to, on how many of the cases,
// and what could come next. It suggests, nothing starts by itself (runs-cases-waves#D35).
import {
	type OverviewExperiment,
	type OverviewVerdict,
	type OverviewVersion,
	questionWordOf,
} from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { casesIn, casesUnjudged } from "./case-cover";
import { casesWithNoRun, NO_RUN, standsOnRuns } from "./listed-cases";
import { FIRST_WAVE, moreCasesOf } from "./more-cases";

/** The version judged last. */
const judgedLast = ({ versions, comparisons }: OverviewExperiment) =>
	versions
		.flatMap((version) => {
			const its = comparisons.find(({ n }) => n === version.result);
			return its?.judgedAt && !version.original && !version.earlierQuestions
				? [{ version, judgedAt: its.judgedAt, verdicts: its.verdicts }]
				: [];
		})
		.reduce<
			| {
					version: OverviewVersion;
					judgedAt: string;
					verdicts: OverviewVerdict[];
			  }
			| undefined
		>(
			(last, each) => (last && last.judgedAt >= each.judgedAt ? last : each),
			undefined,
		);

/** `another version, more cases or the final check`. */
const orWords = (choices: readonly string[]): string =>
	`${choices.slice(0, -1).join(", ")} or ${choices.at(-1)}`;

/** None better, none worse: `can't tell`, `the same`, or how many of each, as each criterion's own row has it. */
function evenWords(words: readonly string[]): string {
	const same = words.filter((each) => each === "same").length;
	const open = words.filter((each) => each === "can't tell").length;
	if (!open) return "the same";
	return same
		? `the same on ${countOf(same, "criterion", "criteria")}, can't tell on ${open}`
		: "can't tell";
}

export interface WaveDone {
	version: string;
	what: string;
	rest: string;
	/** What the agent could be told, for more cases. */
	sentence?: string;
}

export function waveDone(experiment: OverviewExperiment): WaveDone | undefined {
	const last = judgedLast(experiment);
	const stands = standsOnRuns(last?.version.stands ?? [], experiment.everyCase);
	const noRun = casesWithNoRun(experiment).length;
	const judged = casesIn(stands, "judged");
	if (!last || !judged) return undefined;
	const { name, against, judgedTakenOut } = last.version;
	const than = against ? ` than ${against}` : "";
	const beside = against ? ` against ${against}` : "";
	const words = last.verdicts.map(questionWordOf);
	const [better, worse] = (["better", "worse"] as const).map(
		(word) => words.filter((each) => each === word).length,
	) as [number, number];
	const [isBetter, isWorse] = [better > 0, worse > 0];
	const open = casesIn(stands, "not tried");
	const left = casesUnjudged(stands);
	const on =
		judged === stands.length
			? judged === 1
				? "on the one case"
				: `on all ${judged} cases`
			: `on ${judged} of ${countOf(stands.length, "case")}`;
	const onLeft = `${on}${judgedTakenOut?.length ? " left in the list" : ""}`;
	const what =
		isBetter && isWorse
			? `${name} is better${than} on ${better} ${better === 1 ? "criterion" : "criteria"} and worse on ${worse}, ${onLeft}`
			: isBetter
				? `${name} is better${than}, ${onLeft}`
				: isWorse
					? `${name} is worse${than}, ${onLeft}`
					: `${name}${beside} ${onLeft}, ${evenWords(words)}`;
	const isGain = isBetter && !isWorse;
	const others = open === 1 ? "the other case" : `the other ${open} cases`;
	// all of it judged: what is open to do, whatever it came to
	const choices = [
		"another version",
		"more cases",
		...(last.version.decided ? [] : ["the final check"]),
	];
	const rest = [
		left ? `${countOf(left, "case")} not judged yet.` : "",
		!open
			? left
				? ""
				: `What can come next: ${orWords(choices)}.`
			: isGain || judged < FIRST_WAVE
				? `${countOf(open, "case")} not tried yet.`
				: `Go to the next version, or run ${name} on ${others}.`,
		noRun ? `${countOf(noRun, "case")} with ${NO_RUN}.` : "",
	]
		.filter(Boolean)
		.join(" ");
	const sentence = moreCasesOf(experiment, last.version)?.sentence;
	return {
		version: name,
		what: `Done: ${what}.`,
		rest,
		...(sentence ? { sentence } : {}),
	};
}
