// A comparison as it is read, by `compare` and `show compare:<n>`, and by the page: its setup, how far its judges are, and
// its numbers, worked out again from the picks at each read.
import { existsSync } from "node:fs";
import type {
	ComparedPair,
	ComparedReply,
	Comparison,
	ComparisonDetail,
	ComparisonNumbers,
	Side,
	Trust,
	VersionKey,
} from "@graph-bench/contracts";
import {
	Experiment,
	type ExperimentContext,
	type HeldVersion,
} from "../experiment";
import { Lab } from "../lab";
import { type ComparisonRecord, isJudged, type PairRecord } from "../records";
import { translationsOf, trustOf } from "./calibration";
import { numbersOf, wholeOf } from "./compare-numbers";
import { addressOf, casesUnread, commonCases } from "./compare-pairs";
import { sentOf } from "./compare-sent";
import { judgeFilesStatus, judgesInLines } from "./judge-status";

const wordsIn = (text: string): number =>
	text.split(/\s+/).filter(Boolean).length;

/** A pair whose judge gave it a pick, or that needed none. */
const isPicked = isJudged;

/** Which judges have answered: at least one pair of theirs has a pick, or none is left open. */
export const filesAnswered = (
	record: ComparisonRecord,
	pairs: readonly PairRecord[],
): boolean[] =>
	record.setup.files.map((_, at) => {
		const filed = pairs.filter((pair) => pair.file === at + 1);
		return filed.length === 0 || filed.some(isPicked);
	});

/** Read once between two writes: the page asks for every comparison of an experiment. */
export const comparisonOf = (
	context: ExperimentContext,
	record: ComparisonRecord,
): Comparison =>
	context.records.kept(`comparison ${record.id}`, () =>
		readComparison(context, record),
	);

/** One of its samples was read by an earlier comparison: as its pairs say `reused`. */
const isReused = (context: ExperimentContext, { id }: ComparisonRecord) => {
	const readBy = context.records.comparisons.readBy();
	return context.records.comparisons
		.pairsOf(id)
		.some((pair) =>
			[pair.a, pair.b].some((side) =>
				readBy.get(addressOf(side))?.some((other) => other < id),
			),
		);
};

/** An dedicated judge's grades by side and criterion, the numbers alone. */
const singleGradesOf = (
	single: NonNullable<PairRecord["single"]>,
): Record<Side, Record<string, number>> => ({
	a: Object.fromEntries(
		Object.entries(single.a).map(([name, { grade }]) => [name, grade]),
	),
	b: Object.fromEntries(
		Object.entries(single.b).map(([name, { grade }]) => [name, grade]),
	),
});

/** What its pairs come to: a read works it out, and the word of it is kept as it ends. */
export const numbersIn = (
	{ setup }: Pick<ComparisonRecord, "setup">,
	pairs: readonly PairRecord[],
	/** The criteria version `a` targets: they lead the evidence line. */
	targets: readonly string[] = [],
	/** By criterion, from the person's calibration; absent, `not calibrated`. */
	trust: Readonly<Record<string, Trust>> = {},
): ComparisonNumbers | undefined =>
	numbersOf(
		pairs.map((pair) => ({
			...pair,
			...(pair.criteria
				? {
						picks: Object.fromEntries(
							Object.entries(pair.criteria).map(([name, { pick }]) => [
								name,
								pick,
							]),
						),
					}
				: {}),
			...(pair.single ? { singleGrades: singleGradesOf(pair.single) } : {}),
			words: { a: wordsIn(pair.a.text), b: wordsIn(pair.b.text) },
			answers: `${addressOf(pair.a)} ${addressOf(pair.b)}`,
			isEqual: pair.a.text.trim() === pair.b.text.trim(),
		})),
		{
			kind: setup.kind,
			criteria: setup.criteria.map(({ name }) => name),
			guardrails: setup.criteria.flatMap(({ name, guardrail }) =>
				guardrail ? [name] : [],
			),
			single: setup.criteria.flatMap(({ name, grader }) =>
				grader === "single" ? [name] : [],
			),
			tops: Object.fromEntries(
				setup.criteria.flatMap(({ name, scale }) =>
					scale ? [[name, scale.length]] : [],
				),
			),
			scripts: setup.scripts ?? [],
			thresholds: Object.fromEntries(
				setup.criteria.flatMap(({ name, threshold }) =>
					threshold ? [[name, threshold]] : [],
				),
			),
			isShort: setup.isShort,
			isCut: setup.leftOut?.tooMany,
			targets,
			trust,
		},
	);

/** What the version targets, and each criterion's trust under the comparison's rubric: what its evidence is read with. */
export function evidenceReadingOf(
	context: ExperimentContext,
	record: ComparisonRecord,
): { targets: string[]; trust: Record<string, Trust> } {
	const experiment = context.records.experiments.get(record.experiment);
	const rubric =
		experiment &&
		Experiment.rubrics(experiment).find(({ n }) => n === record.setup.rubric);
	return {
		targets: Experiment.targetsOf(context, record.experiment, record.a),
		trust:
			experiment && rubric
				? Object.fromEntries(
						record.setup.criteria.map(({ name }) => [
							name,
							trustOf(context, experiment, rubric, name),
						]),
					)
				: {},
	};
}

/** What the two's comparisons before this one read: a fresh one's answers are none of these. */
const readBefore = (
	context: ExperimentContext,
	record: ComparisonRecord,
): ReadonlySet<string> => {
	const { comparisons } = context.records;
	return new Set(
		comparisons
			.of(record.experiment)
			.filter(
				(each) =>
					each.id < record.id &&
					[record.a, record.b].every((key) => key === each.a || key === each.b),
			)
			.flatMap((each) =>
				comparisons
					.pairsOf(each.id)
					.flatMap((pair) => [addressOf(pair.a), addressOf(pair.b)]),
			),
	);
};

/**
 * The cases it is on: every shared one, or for a `--fresh` one those with answers not read before; of them, those that
 * gave no pick and why, named where they still add up to the count.
 */
function casesIn(
	context: ExperimentContext,
	record: ComparisonRecord,
	pairs: readonly PairRecord[],
	numbers: ComparisonNumbers | undefined,
): Pick<Comparison, "casesFresh" | "unpaired"> {
	const { setup } = record;
	const isFresh = setup.fresh || setup.freshCases;
	if (!numbers || (!isFresh && numbers.cases >= setup.casesShared)) return {};
	const experiment = context.records.experiments.get(record.experiment);
	const versions = experiment && Experiment.versions(context, experiment);
	const [a, b] = [versions?.get(record.a), versions?.get(record.b)];
	// kept since it is recorded; before, worked out from what the two's earlier comparisons read
	const fresh =
		setup.freshCases ??
		(isFresh && a && b
			? casesUnread(context, a, b, readBefore(context, record))
			: undefined);
	if (fresh && fresh.length < numbers.cases) return {};
	const on = fresh ?? (a && b ? commonCases(a, b) : []);
	const picked = new Set(
		pairs.flatMap((pair) => (isJudged(pair) ? [pair.case] : [])),
	);
	const unpaired = on.filter((each) => !picked.has(each));
	const missing = (fresh?.length ?? setup.casesShared) - numbers.cases;
	const { leftOut } = setup;
	return {
		...(fresh ? { casesFresh: fresh.length } : {}),
		// a case sent since has joined the shared ones: which were missing then cannot be told
		...(missing > 0 && unpaired.length === missing
			? {
					unpaired: unpaired.map((each) => ({
						case: each,
						why: pairs.some((pair) => pair.case === each)
							? "no pick"
							: leftOut?.why.length
								? `left out: ${leftOut.why.join("; ")}`
								: "not in this comparison's draw",
					})),
				}
			: {}),
	};
}

/**
 * While unfinished: its judges' state, or that it is stopped, no judge at work (v1-F26): its experiment ended, or
 * every judge file is gone from disk.
 */
function stoppedOf(
	record: ComparisonRecord,
	experiment: { ended?: string } | undefined,
	pairs: readonly PairRecord[],
): Pick<Comparison, "judgesIn" | "stopped"> {
	if (record.ended || record.setup.imported) return {};
	if (experiment?.ended) return { stopped: "experiment ended" };
	const files = [
		...record.setup.files,
		...(record.setup.single ?? []).flatMap((each) => each.files),
	];
	if (files.length > 0 && files.every((path) => !existsSync(path)))
		return { stopped: "judge files gone" };
	return { judgesIn: judgesInLines(judgeFilesStatus(record, pairs)) };
}

function readComparison(
	context: ExperimentContext,
	record: ComparisonRecord,
): Comparison {
	const { setup } = record;
	const experiment = context.records.experiments.get(record.experiment);
	const pairs = context.records.comparisons.pairsOf(record.id);
	const singleFiles = (setup.single ?? []).flatMap(({ files }) => files);
	const singleIn = new Set(
		record.ended
			? []
			: judgeFilesStatus(record, pairs)
					.filter((each) => each.kind === "single" && each.state === "in")
					.map((each) => each.path),
	);
	const isDone = (file: number) =>
		pairs.every((pair) => pair.file !== file || isPicked(pair));
	const numbers = record.ended
		? (() => {
				const { targets, trust } = evidenceReadingOf(context, record);
				return numbersIn(record, pairs, targets, trust);
			})()
		: undefined;
	const held = context.records.comparisons.of(record.experiment);
	const isOfBoth = ({ a, b }: ComparisonRecord) =>
		(a === record.a && b === record.b) || (a === record.b && b === record.a);
	const earlier = held.flatMap((each) => {
		const found = Experiment.findingOn(each, record.a);
		return each.id < record.id &&
			setup.kind !== "selfCheck" &&
			found &&
			isOfBoth(each)
			? [{ n: each.id, found }]
			: [];
	});
	const same =
		setup.kind === "selfCheck"
			? undefined
			: held.findLast(
					(each) =>
						each.setup.kind === "selfCheck" &&
						each.ended &&
						each.setup.rubric === setup.rubric,
				);
	const sameNumbers = same && comparisonOf(context, same).numbers;
	const itself = sameNumbers?.consistency && { ...sameNumbers.consistency };
	return {
		n: record.id,
		at: record.at,
		a: record.a,
		b: record.b,
		kind: setup.kind,
		// by the pairs' own rule: fresh only where no earlier comparison had read one of its samples
		...(setup.fresh && !isReused(context, record) ? { fresh: true } : {}),
		...(setup.choseBy ? { choseBy: setup.choseBy } : {}),
		...(experiment && Experiment.measuresKeep(context, experiment, record)
			? { fromStart: true }
			: {}),
		...(earlier.length ? { earlier } : {}),
		casesShared: setup.casesShared,
		...casesIn(context, record, pairs, numbers),
		rubric: setup.rubric ?? 1,
		...(setup.again ? { again: setup.again } : {}),
		// the picking judges and the single graders alike: a rubric may have no picking judge
		judges: {
			count:
				setup.files.filter((_, at) => record.ended || isDone(at + 1)).length +
				singleFiles.filter((path) => record.ended || singleIn.has(path)).length,
			of: setup.files.length + singleFiles.length,
		},
		...stoppedOf(record, experiment, pairs),
		...(setup.lastPickAt && !record.ended
			? { lastPickAt: setup.lastPickAt }
			: {}),
		...(setup.replies ? { replies: setup.replies } : {}),
		...(setup.imported
			? {
					imported: {
						judge: setup.imported.judge,
						blind: setup.imported.blind,
					},
				}
			: {}),
		failed: setup.failed,
		...(setup.leftOut ? { leftOut: setup.leftOut } : {}),
		messagesLeftOut: setup.messagesLeftOut,
		...sourcedOf(setup.facts),
		...(numbers
			? {
					numbers: {
						...numbers,
						...(numbers.consistency
							? {
									selfCheck: numbers.consistency,
									ordersAgree: numbers.consistency,
								}
							: {}),
					},
				}
			: {}),
		...(itself && same
			? {
					selfCheck: { n: same.id, ...itself },
					againstItself: { n: same.id, ...itself },
				}
			: {}),
	};
}

/** A version's words and how it is said; its key's when the experiment no longer holds it. */
export const namesOf = (
	context: ExperimentContext,
	experiment: number,
	key: VersionKey,
): Pick<HeldVersion, "name" | "label"> => {
	const held = context.records.experiments.get(experiment);
	const words = key.replace(/^why:/, "");
	return (
		(held && Experiment.versions(context, held).get(key)) ?? {
			name: words,
			label: `"${words}"`,
		}
	);
};

const RESULTS = { a: "won", b: "lost", tie: "tied" } as const;

/** `GET /api/comparisons/:n`: its pairs from the start, their samples and what they answer; what the judges found only once it is finished. */
export function comparisonDetail(
	context: ExperimentContext,
	n: number,
): ComparisonDetail | undefined {
	const record = context.records.comparisons.get(n);
	if (!record) return undefined;
	const pairs = context.records.comparisons.pairsOf(n);
	// while its judges are out a pair is its samples alone: no pick, why or grade, the picked ones neither
	const isOut = !record.ended;
	const byCase = Map.groupBy(pairs, (pair) => pair.case);
	const experiment = context.records.experiments.get(record.experiment);
	const callOf = (side: Side, { variant, n: nth }: PairRecord["a"]) =>
		experiment &&
		Experiment.calls(context, experiment, record[side]).get(
			`${variant}/${nth}`,
		);
	const readBy = context.records.comparisons.readBy();
	const replyOf = (pair: PairRecord, side: Side): ComparedReply => {
		const { variant, n: number, text } = pair[side];
		const held = record.setup.replies
			? context.records.tries
					.ofVariant(variant)
					.find((each) => each.kind === "try" && each.n === number)
			: undefined;
		const grades = isOut ? undefined : pair.grades?.[side];
		const single = isOut ? undefined : pair.single?.[side];
		const flags = Object.entries(single ?? {}).flatMap(([criterion, said]) =>
			(said.flags ?? []).map((flag) => ({ criterion, ...flag })),
		);
		const address = addressOf(pair[side]);
		const translation = translationsOf(record.setup, pair)[side];
		const checks = (record.setup.scripts ?? []).map((ran) => {
			const mark = pair.checks?.[side]?.[ran.name] ?? null;
			return {
				name: ran.name,
				pass: mark ? mark.pass : null,
				...(mark?.why ? { why: mark.why } : {}),
				...(ran.guardrail ? { guardrail: true as const } : {}),
			};
		});
		return {
			address,
			...(callOf(side, pair[side]) ?? { call: number, sentAt: record.at }),
			...(readBy.get(address)?.some((id) => id < n) ? { reused: true } : {}),
			text,
			...(translation ? { translation } : {}),
			...(held ? { raw: Lab.replyText(held) } : {}),
			words: wordsIn(text),
			...(grades || single
				? {
						grades: {
							...grades,
							...singleGradesOf({ a: single ?? {}, b: {} }).a,
						},
					}
				: {}),
			// the mean is the picking judge's alone: an dedicated judge's grade is on its own scale, read apart
			...(grades && Object.keys(grades).length
				? { grade: Math.round(wholeOf(grades) * 10) / 10 }
				: {}),
			...(flags.length ? { flags } : {}),
			...(checks.length ? { checks } : {}),
		};
	};
	return {
		...comparisonOf(context, record),
		experiment: `exp:${record.experiment}`,
		names: {
			a: namesOf(context, record.experiment, record.a).name,
			b: namesOf(context, record.experiment, record.b).name,
		},
		sent: sentOf(context, pairs),
		pairs: pairs.map((pair): ComparedPair => {
			const held = byCase.get(pair.case) ?? [];
			return {
				n: pair.n,
				case: pair.case,
				nth: held.indexOf(pair) + 1,
				of: held.length,
				...(isOut
					? {}
					: pair.better
						? { result: RESULTS[pair.better] }
						: // judged by criterion: its picks are in `criteria`, no result as a whole; one in no judge's file owes none
							pair.criteria || pair.file === undefined
							? {}
							: { result: "no pick" as const }),
				first: pair.first,
				...(pair.why && !isOut ? { why: pair.why } : {}),
				...(pair.criteria && !isOut ? { criteria: pair.criteria } : {}),
				a: replyOf(pair, "a"),
				b: replyOf(pair, "b"),
			};
		}),
		facts: record.setup.facts,
	};
}

/** The cases `--sources` stood in on, of them; nothing without it. */
function sourcedOf(
	facts: Record<string, { source?: string }>,
): Pick<Comparison, "sourced"> {
	const all = Object.values(facts);
	const count = all.filter(({ source }) => source).length;
	return count ? { sourced: { count, of: all.length } } : {};
}
