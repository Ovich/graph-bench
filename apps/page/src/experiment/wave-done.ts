// What the head's line says once a version's wave is judged and nothing goes on: its score, on how many of the cases, and the
// final check's beside it, on its own; then what is left to run or to judge (runs-cases-waves#D35).
import type {
	OverviewExperiment,
	OverviewVerdict,
	OverviewVersion,
} from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { casesIn, casesUnjudged } from "./case-cover";
import { identifierOf } from "./criterion-name";
import { casesWithNoRun, NO_RUN, standsOnRuns } from "./listed-cases";
import { moreCasesOf } from "./more-cases";
import {
	figureOf,
	gradesOf,
	type ResultTone,
	resultOf,
} from "./verdict-figures";
import { chartedOf, criteriaOf } from "./version-chart";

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

/** One result as the line has it: `v4 ▲ +61 16 cases`. */
export interface WaveFigure {
	/** Whose it is, or of which other criterion; none where the one before says it. */
	of: string;
	mark: string;
	tone: ResultTone;
	/** `+61`; the result's word where it has no score. */
	score: string;
	/** `16 cases`, `8 of 16 cases`. */
	on?: string;
}

export interface WaveDone {
	version: string;
	/** The same in words, for one line of text. */
	what: string;
	figures: WaveFigure[];
	rest: string;
	/** What the agent could be told, for more cases. */
	sentence?: string;
}

/** The deciding criterion's result, then every other one that got better or worse: none is hidden behind the first. */
function figuresOf(
	experiment: OverviewExperiment,
	verdicts: readonly OverviewVerdict[],
	of: string,
	on: string,
): WaveFigure[] {
	const decides = chartedOf(criteriaOf(experiment), undefined)?.name;
	const main =
		verdicts.find(({ reading }) => reading === decides) ?? verdicts[0];
	if (!main) return [];
	const figure = (verdict: OverviewVerdict) => {
		const { mark, tone, word } = resultOf(verdict);
		const score = gradesOf(verdict)?.change ?? figureOf(verdict);
		return { mark, tone, score: score || word };
	};
	return [
		{ of, ...figure(main), on },
		...verdicts
			.filter((each) => each !== main && resultOf(each).tone !== "plain")
			.map((each) => ({ of: identifierOf(each.reading), ...figure(each) })),
	];
}

const figureWords = ({ of, mark, score, on }: WaveFigure): string =>
	[of, mark, score, on].filter(Boolean).join(" ");

export function waveDone(experiment: OverviewExperiment): WaveDone | undefined {
	const last = judgedLast(experiment);
	const stands = standsOnRuns(last?.version.stands ?? [], experiment.everyCase);
	const noRun = casesWithNoRun(experiment).length;
	const judged = casesIn(stands, "judged");
	if (!last || !judged) return undefined;
	const { name, against, judgedTakenOut, confirmation } = last.version;
	const open = casesIn(stands, "not tried");
	const left = casesUnjudged(stands);
	const on = `${open || left ? `${judged} of ` : ""}${countOf(
		open || left ? stands.length : judged,
		"case",
	)}${judgedTakenOut?.length ? " left in the list" : ""}`;
	const confirming = experiment.comparisons.find(
		({ n, judgedAt }) => n === confirmation && judgedAt,
	);
	const figures = [
		...figuresOf(
			experiment,
			last.verdicts,
			against ? `${name} against ${against}` : name,
			on,
		),
		...(confirming
			? figuresOf(
					experiment,
					confirming.verdicts,
					"confirmation",
					countOf(
						casesIn(
							standsOnRuns(confirming.stands ?? [], experiment.everyCase),
							"judged",
						),
						"case",
					),
				)
			: []),
	];
	const rest = [
		left ? `${countOf(left, "case")} not judged yet.` : "",
		open ? `${countOf(open, "case")} not tried yet.` : "",
		noRun ? `${countOf(noRun, "case")} with ${NO_RUN}.` : "",
	]
		.filter(Boolean)
		.join(" ");
	const sentence = moreCasesOf(experiment, last.version)?.sentence;
	return {
		version: name,
		what: figures.map(figureWords).join(" · "),
		figures,
		rest,
		...(sentence ? { sentence } : {}),
	};
}
