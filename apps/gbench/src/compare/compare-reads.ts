// A comparison as it is read, by `compare` and `show compare:<n>`, and by the page: its setup, how far its judges are, and
// its numbers, worked out again from the picks at each read.
import type {
	ComparedPair,
	ComparedReply,
	Comparison,
	ComparisonDetail,
	ComparisonNumbers,
	Side,
	VersionKey,
} from "@graph-bench/contracts";
import {
	Experiment,
	type ExperimentContext,
	type HeldVersion,
} from "../experiment";
import { Lab } from "../lab";
import { type ComparisonRecord, type PairRecord, sidePicked } from "../records";
import { numbersOf, wholeOf } from "./compare-numbers";
import { addressOf } from "./compare-pairs";
import { humanJudgingOf, translationsOf } from "./human-judging";

const wordsIn = (text: string): number =>
	text.split(/\s+/).filter(Boolean).length;

/** A pair whose judge gave it a pick, or that needed none. */
const isPicked = (pair: PairRecord) => pair.better !== undefined;

/** Which judges have answered: at least one pair of theirs has a pick, or none is left open. */
export const filesAnswered = (
	record: ComparisonRecord,
	pairs: readonly PairRecord[],
): boolean[] =>
	record.setup.files.map((_, at) => {
		const own = pairs.filter((pair) => pair.file === at + 1);
		return own.length === 0 || own.some(isPicked);
	});

/** Read once between two writes: the page asks for every comparison of an experiment. */
export const comparisonOf = (
	context: ExperimentContext,
	record: ComparisonRecord,
): Comparison =>
	context.records.kept(`comparison ${record.id}`, () =>
		readComparison(context, record),
	);

/** What its pairs come to: a read works it out, and the word of it is kept as it ends. */
export const numbersIn = (
	{ setup }: Pick<ComparisonRecord, "setup">,
	pairs: readonly PairRecord[],
): ComparisonNumbers | undefined =>
	numbersOf(
		pairs.map((pair) => ({
			...pair,
			words: { a: wordsIn(pair.a.text), b: wordsIn(pair.b.text) },
			answers: `${addressOf(pair.a)} ${addressOf(pair.b)}`,
			isEqual: pair.a.text.trim() === pair.b.text.trim(),
		})),
		{
			kind: setup.kind,
			criteria: setup.criteria.map(({ name }) => name),
			isShort: setup.isShort,
		},
	);

function readComparison(
	context: ExperimentContext,
	record: ComparisonRecord,
): Comparison {
	const { setup } = record;
	const experiment = context.records.experiments.get(record.experiment);
	const pairs = context.records.comparisons.pairsOf(record.id);
	const isDone = (file: number) =>
		pairs.every((pair) => pair.file !== file || isPicked(pair));
	const numbers = record.ended ? numbersIn(record, pairs) : undefined;
	const human = humanJudgingOf(record, pairs);
	const held = context.records.comparisons.of(record.experiment);
	const isOfBoth = ({ a, b }: ComparisonRecord) =>
		(a === record.a && b === record.b) || (a === record.b && b === record.a);
	const earlier = held.flatMap((each) => {
		const found = Experiment.findingOn(each, record.a);
		return each.id < record.id &&
			setup.kind !== "same" &&
			found &&
			isOfBoth(each)
			? [{ n: each.id, found }]
			: [];
	});
	const same =
		setup.kind === "same"
			? undefined
			: held.findLast(
					(each) =>
						each.setup.kind === "same" &&
						each.ended &&
						each.setup.rubric === setup.rubric,
				);
	const itself = same && comparisonOf(context, same).numbers?.ordersAgree;
	return {
		n: record.id,
		at: record.at,
		a: record.a,
		b: record.b,
		kind: setup.kind,
		...(setup.fresh ? { fresh: true } : {}),
		...(setup.choseBy ? { choseBy: setup.choseBy } : {}),
		...(experiment && Experiment.measuresKeep(context, experiment, record)
			? { fromStart: true }
			: {}),
		...(earlier.length ? { earlier } : {}),
		casesShared: setup.casesShared,
		rubric: setup.rubric ?? 1,
		...(setup.again ? { again: setup.again } : {}),
		judges: {
			count: setup.files.filter((_, at) => record.ended || isDone(at + 1))
				.length,
			of: setup.files.length,
		},
		...(setup.lastPickAt && !record.ended
			? { lastPickAt: setup.lastPickAt }
			: {}),
		...(setup.replies ? { replies: setup.replies } : {}),
		failed: setup.failed,
		messagesLeftOut: setup.messagesLeftOut,
		...(human ? { human } : {}),
		...(numbers ? { numbers } : {}),
		...(itself ? { againstItself: { n: same.id, ...itself } } : {}),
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

/** By address, a version's answers numbered in the order they were sent, over all its cases: "v9 call 4". */
function callsOf(
	context: ExperimentContext,
	{ experiment, ...record }: ComparisonRecord,
	side: Side,
): ReadonlyMap<string, { call: number; sentAt: string }> {
	const held = context.records.experiments.get(experiment);
	const version = held && Experiment.versions(context, held).get(record[side]);
	const names = version?.variants.map(({ name }) => name) ?? [];
	return new Map(
		context.records.tries
			.sentOf(names)
			.map((each, at) => [
				addressOf(each),
				{ call: at + 1, sentAt: new Date(each.sentMs).toISOString() },
			]),
	);
}

/** `GET /api/comparisons/:n`: the pairs and the facts only once it is finished, for a pair names its sides. */
export function comparisonDetail(
	context: ExperimentContext,
	n: number,
): ComparisonDetail | undefined {
	const record = context.records.comparisons.get(n);
	if (!record) return undefined;
	const pairs = record.ended ? context.records.comparisons.pairsOf(n) : [];
	const byCase = Map.groupBy(pairs, (pair) => pair.case);
	const sent = {
		a: callsOf(context, record, "a"),
		b: callsOf(context, record, "b"),
	};
	const readBy = context.records.comparisons.readBy();
	const { human } = record.setup;
	const theirs = new Map(
		human?.finishedAt ? human.pairs.map((pair) => [pair.n, pair]) : [],
	);
	const replyOf = (pair: PairRecord, side: Side): ComparedReply => {
		const { variant, n: number, text } = pair[side];
		const held = record.setup.replies
			? context.records.tries
					.ofVariant(variant)
					.find((each) => each.kind === "try" && each.n === number)
			: undefined;
		const grades = pair.grades?.[side];
		const address = addressOf(pair[side]);
		const translation = translationsOf(record.setup, pair)[side];
		return {
			address,
			...(sent[side].get(address) ?? { call: number, sentAt: record.at }),
			...(readBy.get(address)?.some((id) => id < n) ? { reused: true } : {}),
			text,
			...(translation ? { translation } : {}),
			...(held ? { raw: Lab.replyText(held) } : {}),
			words: wordsIn(text),
			...(grades
				? { grades, grade: Math.round(wholeOf(grades) * 10) / 10 }
				: {}),
		};
	};
	return {
		...comparisonOf(context, record),
		experiment: `exp:${record.experiment}`,
		names: {
			a: namesOf(context, record.experiment, record.a).name,
			b: namesOf(context, record.experiment, record.b).name,
		},
		pairs: pairs.map((pair): ComparedPair => {
			const held = byCase.get(pair.case) ?? [];
			const pick = theirs.get(pair.n);
			const picked = pick && sidePicked(pick);
			return {
				n: pair.n,
				case: pair.case,
				nth: held.indexOf(pair) + 1,
				of: held.length,
				result: pair.better ? RESULTS[pair.better] : "no pick",
				first: pair.first,
				...(pair.why ? { why: pair.why } : {}),
				...(picked
					? {
							human: {
								result: RESULTS[picked],
								...(pick.why ? { why: pick.why } : {}),
							},
						}
					: {}),
				a: replyOf(pair, "a"),
				b: replyOf(pair, "b"),
			};
		}),
		facts: record.ended ? record.setup.facts : {},
	};
}
