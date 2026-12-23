// What a judge is handed of an item (T143): the id an output is shown under, and the fingerprint of all its judge reads of
// it, by which an experiment's answered hand-outs are taken again.
import { createHash } from "node:crypto";
import type { RubricCriterion } from "@graph-bench/contracts";
import type {
	ComparisonSetup,
	DrawnPair,
	JudgeFileRecord,
	SampleRecord,
} from "../records";

/** An output's id in a single grader's file: the same text of one case, under one question, is one reply. */
export const replyIdOf = (reading: string, of: string, text: string): string =>
	`r-${createHash("sha256").update(`${reading}\n${of}\n${text.trim()}`).digest("hex").slice(0, 8)}`;

/**
 * T143: an item's hand-out, hashed: what its judge reads of it (the question, the case, the lines shown in their order)
 * and the round, a self-check's second grading being another judge's by design.
 */
export const handedOutAsOf = (
	{ grader, name, asks, scale }: RubricCriterion,
	caseName: string,
	lines: readonly (readonly [string, string])[],
	isAgain = false,
): string =>
	createHash("sha256")
		.update(
			JSON.stringify([
				grader,
				name,
				asks,
				scale ?? null,
				isAgain,
				caseName,
				lines,
			]),
		)
		.digest("hex")
		.slice(0, 16);

type JudgeItem = JudgeFileRecord["items"][number];
type ShownLines = [string, string][];

/** What files hand out: every item's fingerprint. */
export const handedOutIn = (files: readonly JudgeFileRecord[]): Set<string> =>
	new Set(
		files.flatMap((file) =>
			file.items.flatMap((item) => item.handedOutAs ?? []),
		),
	);

/**
 * T143: the lines a judge is shown of an item, in their order: what is read before (the store read), then its output, or
 * a pair's two, first as A. The one source of the file written, its hand-out's hash and a draw's reconstruction.
 */
export const shownLinesOf = (
	before: readonly (readonly [string, string])[],
	outputs: readonly [string] | readonly [string, string],
): ShownLines => [
	...before.map(([label, text]): [string, string] => [label, text]),
	...(outputs.length === 1
		? [["output", outputs[0]] as [string, string]]
		: [
				["output A", outputs[0]] as [string, string],
				["output B", outputs[1]] as [string, string],
			]),
];

/**
 * T143b: what an item of a comparison drawn before T143 was handed out as, from what its draw recorded (the questions as
 * they were, the pairs, the texts its judges read, the store reads shown); undefined where an input went unrecorded: a
 * fingerprint is exact or none, never a guess. `sampleOf` tells a sample's store, to know a pair was shown none.
 */
export function recordedHandOutOf(
	setup: ComparisonSetup,
	sampleOf: (id: string) => Pick<SampleRecord, "store"> | undefined,
): (file: JudgeFileRecord, item: JudgeItem) => string | undefined {
	const questionOf = new Map(setup.criteria.map((each) => [each.name, each]));
	const pairOf = new Map(setup.pairs.map((pair) => [pair.id, pair]));
	const storeReadOf = new Map(
		(setup.storeReads ?? []).map(({ pair, text }) => [pair, text]),
	);
	const textOf = (sample: string, reading: string) =>
		setup.readTexts?.find(
			(each) => each.sample === sample && each.readings.includes(reading),
		)?.text;
	const hasNoStore = (sample: string) => {
		const record = sampleOf(sample);
		return record !== undefined && !record.store;
	};
	/** The store read shown before a pair's outputs: none under a reader, else recorded since T97, else known to be none. */
	const storeLinesOf = (
		question: RubricCriterion,
		pair: DrawnPair,
	): ShownLines | undefined => {
		const recorded = storeReadOf.get(pair.id);
		if (question.reader) return [];
		if (recorded !== undefined) return [["store read", recorded]];
		if (setup.storeReads || (hasNoStore(pair.a) && hasNoStore(pair.b)))
			return [];
		return undefined;
	};
	return (file, item) => {
		const question = questionOf.get(file.reading);
		if (!question) return undefined;
		if ("first" in item) {
			const pair = pairOf.get(item.pair);
			if (!pair) return undefined;
			const store = storeLinesOf(question, pair);
			const [a, b] = [
				textOf(pair.a, question.name),
				textOf(pair.b, question.name),
			];
			if (!store || a === undefined || b === undefined) return undefined;
			const [first, second] = item.first === "a" ? [a, b] : [b, a];
			return handedOutAsOf(
				question,
				pair.case,
				shownLinesOf(store, [first, second]),
			);
		}
		// an output is shown with the store read of the first pair that gave it
		const [sample] = item.samples;
		const pair = setup.pairs.find(
			(each) => each.a === sample || each.b === sample,
		);
		if (!sample || !pair) return undefined;
		const store = storeLinesOf(question, pair);
		const text = textOf(sample, question.name);
		if (!store || text === undefined) return undefined;
		if (replyIdOf(question.name, pair.case, text) !== item.id) return undefined;
		return handedOutAsOf(
			question,
			pair.case,
			shownLinesOf(store, [text]),
			file.grader === "single" && file.again === true,
		);
	};
}
