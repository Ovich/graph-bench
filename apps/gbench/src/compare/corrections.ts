// What the human's correction of the judges says (their finished blind picks, the records' `calibration`): how far the
// judges agree, the pairs they picked otherwise, and where they fail on them. Read by the agent to revise the rubric;
// never given to a judge.
import {
	type ComparedPair,
	type Comparison,
	type ComparisonDetail,
	type Corrected,
	type Count,
	type Disagreement,
	type Disagreements,
	EXIT,
	type Side,
	TRUSTED_FROM,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { Experiment, type ExperimentContext } from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf } from "../lib/verb-answers";
import { type ComparisonRecord, type PairRecord, sidePicked } from "../records";

type Theirs = { side: Side | "tie"; why?: string };

/** The comparison whose finished picks stand against this one's judges: its own, else, through `--again`, the one before. */
function picksFor(
	context: ExperimentContext,
	record: ComparisonRecord,
): { n: number; picks: Map<number, Theirs> } | undefined {
	const { calibration, again } = record.setup;
	if (calibration?.finishedAt)
		return {
			n: record.id,
			picks: new Map(
				calibration.pairs.flatMap((pair) => {
					const side = sidePicked(pair);
					return side
						? [[pair.n, { side, ...(pair.why ? { why: pair.why } : {}) }]]
						: [];
				}),
			),
		};
	const before = again ? context.records.comparisons.get(again) : undefined;
	// --again keeps the pairs and their numbers: a pick on one is a pick on the other
	return before && before.id < record.id
		? picksFor(context, before)
		: undefined;
}

/** Their picks against a judge's, pair by pair. */
function agreementOf(
	picks: Map<number, Theirs>,
	pairs: readonly PairRecord[],
): Omit<Corrected, "n" | "before"> {
	const both = pairs.flatMap((pair) => {
		const theirs = picks.get(pair.n);
		return theirs && pair.better
			? [{ theirs: theirs.side, judge: pair.better }]
			: [];
	});
	const decided = both.filter(
		({ theirs, judge }) => theirs !== "tie" && judge !== "tie",
	);
	const agreement = {
		count: decided.filter(({ theirs, judge }) => theirs === judge).length,
		of: decided.length,
	};
	return {
		agreement,
		ties: both.length - decided.length,
		differ: both.filter(({ theirs, judge }) => theirs !== judge).length,
		...(agreement.of && agreement.count < agreement.of * TRUSTED_FROM
			? { untrusted: true as const }
			: {}),
	};
}

/** How far a finished comparison's judges agree with the human, and under the rubric before after `--again`. */
export function correctedOf(
	context: ExperimentContext,
	record: ComparisonRecord,
): Corrected | undefined {
	if (!record.ended) return undefined;
	const held = picksFor(context, record);
	if (!held || held.picks.size === 0) return undefined;
	const { comparisons } = context.records;
	const now = agreementOf(held.picks, comparisons.pairsOf(record.id));
	const again = record.setup.again
		? comparisons.get(record.setup.again)
		: undefined;
	return {
		n: held.n,
		...now,
		...(again?.ended
			? {
					before: {
						n: again.id,
						rubric: again.setup.rubric ?? 1,
						agreement: agreementOf(held.picks, comparisons.pairsOf(again.id))
							.agreement,
					},
				}
			: {}),
	};
}

const RESULTS = { a: "won", b: "lost", tie: "tied" } as const;
const sideOf = (result: ComparedPair["result"]): Side | "tie" | undefined =>
	result === "won"
		? "a"
		: result === "lost"
			? "b"
			: result === "tied"
				? "tie"
				: undefined;

/** The pairs picked otherwise, whole, and where the judge fails on them; undefined before the human finished. */
export function disagreementsOf(
	context: ExperimentContext,
	record: ComparisonRecord,
	detail: ComparisonDetail,
): Disagreements | undefined {
	const corrected = correctedOf(context, record);
	const held = picksFor(context, record);
	if (!corrected || !held) return undefined;
	const pairs = detail.pairs.flatMap((pair): Disagreement[] => {
		const theirs = held.picks.get(pair.n);
		const judge = sideOf(pair.result);
		if (!theirs || !judge || theirs.side === judge) return [];
		const facts = detail.facts[pair.case];
		return [
			{
				n: pair.n,
				case: pair.case,
				human: {
					result: RESULTS[theirs.side],
					...(theirs.why ? { why: theirs.why } : {}),
				},
				judge: {
					result: RESULTS[judge],
					...(pair.why ? { why: pair.why } : {}),
				},
				first: pair.first,
				a: pair.a,
				b: pair.b,
				...(facts && (facts.messages.length || facts.source) ? { facts } : {}),
			},
		];
	});
	const picked = pairs.filter(({ judge }) => judge.result !== "tied");
	const judgeSide = ({ judge }: Disagreement): Side =>
		judge.result === "won" ? "a" : "b";
	const count = (
		is: (each: Disagreement) => boolean,
		among = picked,
	): Count => ({
		count: among.filter(is).length,
		of: among.length,
	});
	// a criterion fails where the judge graded the side they picked lower
	const graded = pairs.filter(
		({ human, a, b }) => human.result !== "tied" && a.grades && b.grades,
	);
	const names = [
		...new Set(graded.flatMap(({ a }) => Object.keys(a.grades ?? {}))),
	];
	return {
		n: record.id,
		rubric: record.setup.rubric ?? 1,
		pairs,
		corrected,
		longer: count((each) => {
			const side = judgeSide(each);
			return each[side].words > each[side === "a" ? "b" : "a"].words;
		}),
		first: count((each) => judgeSide(each) === each.first),
		criteria: names.flatMap((name) => {
			const of = graded.filter(
				({ a, b }) =>
					a.grades?.[name] !== undefined && b.grades?.[name] !== undefined,
			);
			const against = of.filter(({ human, a, b }) => {
				const [theirs, other] = human.result === "won" ? [a, b] : [b, a];
				return (theirs.grades?.[name] ?? 0) < (other.grades?.[name] ?? 0);
			});
			return of.length ? [{ name, count: against.length, of: of.length }] : [];
		}),
	};
}

/** The judges, as the verdict says them once the human corrected them: a few words, only when they are not trusted. */
export const untrustedWords = ({
	corrected,
}: Pick<Comparison, "corrected">): string =>
	corrected?.untrusted ? "judges not trusted on this rubric yet" : "";

/** Beside the judges' share, never in it: the correction, how far the judges agree, before and after `--again`. */
export function correctionLines(
	comparison: Pick<Comparison, "n" | "calibration" | "corrected" | "rubric">,
	label: string,
): string[] {
	const { calibration, corrected } = comparison;
	const agree = ({ count, of }: Count) => `${count}/${of}`;
	const lines: string[] = [];
	if (calibration && !calibration.found)
		lines.push(
			`human correction under way, ${calibration.judged.count} of ${calibration.judged.of} pairs so far: tell them nothing of what it found`,
		);
	if (calibration?.found)
		lines.push(
			`human correction: ${plural(calibration.judged.count, "pair")} · ${calibration.found.a} W · ${calibration.found.b} L · ${calibration.found.ties} T for ${label}`,
		);
	if (corrected)
		lines.push(
			[
				`judges agree with the human on ${agree(corrected.agreement)} decided pairs`,
				corrected.before
					? ` under rubric ${comparison.rubric}, ${agree(corrected.before.agreement)} under rubric ${corrected.before.rubric} (compare:${corrected.before.n})`
					: "",
				corrected.ties ? `, ${plural(corrected.ties, "tie")}` : "",
				corrected.n === comparison.n
					? ""
					: `, by the picks of compare:${corrected.n}`,
				corrected.untrusted
					? `: under 2/3, revise the rubric before a keep rests on it`
					: corrected.differ
						? `: ${corrected.differ} picked otherwise`
						: "",
			].join(""),
		);
	return lines;
}

/** What follows a correction with disagreements, under the rubric in force: read them, then propose the revision. */
export function correctionNext(
	context: ExperimentContext,
	record: ComparisonRecord,
	corrected: Corrected | undefined,
): string[] {
	const experiment = context.records.experiments.get(record.experiment);
	if (!corrected?.differ || !experiment) return [];
	if ((record.setup.rubric ?? 1) < Experiment.rubrics(experiment).length)
		return [];
	return [
		gbenchLine("show", `compare:${record.id}`, "--disagreements"),
		gbenchLine("experiment", "--rubric", "<file>", "--why", "<why>"),
	];
}

/** Propose the revision; once the rubric changed, judge the same pairs again by it. */
function nextAfter(
	context: ExperimentContext,
	record: ComparisonRecord,
	differ: number,
): string[] {
	const experiment = context.records.experiments.get(record.experiment);
	const isChanged =
		experiment &&
		(record.setup.rubric ?? 1) < Experiment.rubrics(experiment).length;
	if (isChanged && experiment) {
		const versions = Experiment.versions(context, experiment);
		return [
			gbenchLine(
				"compare",
				...[record.a, record.b].flatMap(
					(key) => versions.get(key)?.address ?? [],
				),
				"--again",
			),
		];
	}
	return differ
		? [gbenchLine("experiment", "--rubric", "<file>", "--why", "<why>")]
		: [gbenchLine("show", `compare:${record.id}`)];
}

/** `show compare:<n> --disagreements`: each pair picked otherwise, whole; then where the judge fails. */
export function disagreementsAnswer(
	context: ExperimentContext & Parameters<typeof answerOf>[0],
	record: ComparisonRecord,
	detail: ComparisonDetail,
	labels: Record<Side, string>,
): VerbAnswer {
	const found = disagreementsOf(context, record, detail);
	if (!found)
		return answerOf(
			context,
			"show",
			`compare:${record.id} has no finished human correction: no disagreement to read`,
			[gbenchLine("show", `compare:${record.id}`)],
			EXIT.refused,
		);
	const { corrected, pairs } = found;
	const share = ({ count, of }: Count) => `${count}/${of}`;
	const indented = (text: string) => text.replace(/^/gm, "    ");
	const word = { won: labels.a, lost: labels.b, tied: "tie" } as const;
	const fails = [
		found.longer.of && `took the longer reply ${share(found.longer)}`,
		found.first.of && `took the one shown first ${share(found.first)}`,
		...found.criteria
			.filter(({ count }) => count)
			.map(
				(each) => `${each.name} graded against the human's pick ${share(each)}`,
			),
	].filter(Boolean);
	const pairLines = (pair: Disagreement) => {
		const grades = (side: Side) =>
			pair[side].grades ? `  ${JSON.stringify(pair[side].grades)}` : "";
		const reply = (side: Side) => [
			`${labels[side]}${pair.first === side ? "  shown first" : ""}  ${pair[side].words} words${grades(side)}`,
			indented(pair[side].text),
		];
		return [
			"",
			`compare:${record.id}/${pair.n}  ${pair.case}: human ${word[pair.human.result]} · judge ${word[pair.judge.result]}`,
			...(pair.human.why ? [`human: ${pair.human.why}`] : []),
			...(pair.judge.why ? [`judge: ${pair.judge.why}`] : []),
			...(pair.facts?.messages ?? []).flatMap(({ role, text }) => [
				`${role}:`,
				indented(text),
			]),
			...(pair.facts?.source ? ["facts:", indented(pair.facts.source)] : []),
			...reply("a"),
			...reply("b"),
		];
	};
	return answerOf(
		context,
		"show",
		[
			`compare:${record.id}  rubric ${found.rubric}: ${plural(pairs.length, "pair")} picked otherwise · judges agree on ${share(corrected.agreement)} decided pairs${corrected.ties ? `, ${plural(corrected.ties, "tie")}` : ""}${corrected.untrusted ? " · under 2/3: judges not trusted on this rubric yet" : ""}`,
			...(fails.length ? [`where the judge fails: ${fails.join(" · ")}`] : []),
			...pairs.flatMap(pairLines),
		].join("\n"),
		nextAfter(context, record, pairs.length),
		EXIT.done,
		found,
	);
}
