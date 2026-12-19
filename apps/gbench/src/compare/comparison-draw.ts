// A comparison drawn (node-replay §3 compare): its pairs, each reading's judge files (pairwise in both orders, each pair's
// side by lot; single graders once, twice in a self-check, in an order by lot), the programmatic checks run, two equal
// outputs settled as a tie. Writes nothing:
// the caller records the setup and writes the files.
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import type { RubricCriterion } from "@graph-bench/contracts";
import type {
	ComparisonSetup,
	DrawnPair,
	JudgeFileRecord,
	JudgementRecord,
	SampleRecord,
} from "../records";
import { shuffled, sideByLot } from "./by-lot";
import { marksOf } from "./checks";
import {
	answersPathOf,
	type CaseShown,
	pairwiseFileOf,
	singleFileOf,
	slugOf,
} from "./judge-files";
import { drawnPairs, type Reading, readingsOf } from "./readings";
import { type SampleText, samplesRead } from "./sample-reading";
import type { verdictBarOf } from "./verdict-bar";

/** Pairs a pairwise file holds at most, outputs a single grader's: few, as one judge's leaning is all its answers'. */
const PAIRS_PER_FILE = 10;
const OUTPUTS_PER_FILE = 20;

export interface DrawAsked {
	experiment: number;
	set: "tuning" | "test" | "fresh";
	a: string;
	b: string;
	criteria: RubricCriterion[];
	judge?: { name: string; text: string };
	reader?: string;
	isChecksOnly: boolean;
	/** How sure its verdicts must be. */
	bar?: ReturnType<typeof verdictBarOf>;
	/** The recorded run each case comes from. */
	runs?: Record<string, string>;
	folder: string;
	samples: { a: SampleRecord[]; b: SampleRecord[] };
	/** Samples of an older commit of a version, left out before the draw (FIX8). */
	olderLeftOut?: ComparisonSetup["olderLeftOut"];
	scripts: { recordsFolder: string; self: readonly string[] };
}

export interface Drawn {
	setup: ComparisonSetup;
	/** The checks' marks and the ties two equal outputs settle. */
	judgements: JudgementRecord[];
	/** Each judge file's text, by path. */
	texts: Map<string, string>;
}

/** Groups kept whole, as many a file as `size` holds; one larger than that has a file of its own. */
function packed<T>(groups: readonly T[][], size: number): T[][] {
	const files: T[][] = [];
	for (const group of groups) {
		const last = files.at(-1);
		if (last && last.length + group.length <= size) last.push(...group);
		else files.push([...group]);
	}
	return files;
}

const chunks = <T>(items: readonly T[], size: number): T[][] =>
	Array.from({ length: Math.ceil(items.length / size) }, (_, at) =>
		items.slice(at * size, at * size + size),
	);

/** The grade of a sample that failed: there is no output to read. */
const LOWEST_GRADE = 1;

const blindId = () => `p-${randomBytes(4).toString("hex")}`;
const replyIdOf = (reading: string, of: string, text: string): string =>
	`r-${createHash("sha256").update(`${reading}\n${of}\n${text.trim()}`).digest("hex").slice(0, 8)}`;

/** What every file of a draw shares: the folder, the samples by id, the texts read and what was left out. */
interface DrawState {
	asked: DrawAsked;
	byId: Map<string, SampleRecord>;
	files: JudgeFileRecord[];
	texts: Map<string, string>;
	/** Each sample's texts as read, the readings that read each (GUI-2: the page shows what the judges read). */
	readTexts: Map<string, Map<string, string[]>>;
	judgements: JudgementRecord[];
	leftOut: ComparisonSetup["leftOut"];
	checksFailed: string[];
}

function keepReadText(
	state: DrawState,
	sample: string,
	reading: string,
	text: string,
) {
	const bySample = state.readTexts.get(sample) ?? new Map<string, string[]>();
	state.readTexts.set(sample, bySample);
	const readings = bySample.get(text) ?? [];
	if (!readings.includes(reading)) readings.push(reading);
	bySample.set(text, readings);
}

/** What failed samples settle on a reading, no judge asked: in a pair the other side wins, graded alone the lowest. */
function settleFailed(
	state: DrawState,
	reading: Reading,
	pairs: readonly DrawnPair[],
) {
	const whyOf = (id: string) => state.byId.get(id)?.failed;
	const isPairwise = reading.criterion.grader === "pairwise";
	const settle = (item: string, value: number, why: string) =>
		state.judgements.push({
			from: "failed",
			item,
			reading: reading.key,
			value,
			why: `failed: ${why}`,
		});
	if (isPairwise)
		for (const pair of pairs) {
			const [a, b] = [whyOf(pair.a), whyOf(pair.b)];
			if (a || b) settle(pair.id, a && b ? 0.5 : a ? 0 : 1, a ?? b ?? "");
		}
	else
		for (const id of new Set(pairs.flatMap((pair) => [pair.a, pair.b]))) {
			const why = whyOf(id);
			if (why) settle(id, LOWEST_GRADE, why);
		}
}

/** Each pair's two texts on this reading, none on a failed side; a pair with an output left out is not judged, and said. */
function readablePairs(
	state: DrawState,
	reading: Reading,
	pairs: readonly DrawnPair[],
): { pair: DrawnPair; a: string | undefined; b: string | undefined }[] {
	const read = samplesRead(
		[...new Set(pairs.flatMap((pair) => [pair.a, pair.b]))].flatMap((id) => {
			const sample = state.byId.get(id);
			return sample && !sample.failed ? sample : [];
		}),
		reading.nodes,
		{ ...state.asked.scripts, name: state.asked.reader },
	);
	const said = new Set<string>();
	const textOf = (id: string): string | undefined => {
		if (state.byId.get(id)?.failed) return undefined;
		const text: SampleText = read.get(id) ?? { leftOut: "no sample" };
		if (typeof text === "string") {
			keepReadText(state, id, reading.key, text);
			return text;
		}
		if (!said.has(id))
			state.leftOut.push({
				sample: id,
				reading: reading.key,
				why: text.leftOut,
			});
		said.add(id);
		return undefined;
	};
	return pairs.flatMap((pair) => {
		const a = textOf(pair.a);
		const b = textOf(pair.b);
		const isRead = (id: string, text: string | undefined) =>
			text !== undefined || state.byId.get(id)?.failed;
		return isRead(pair.a, a) && isRead(pair.b, b) ? [{ pair, a, b }] : [];
	});
}

function drawPairwise(
	state: DrawState,
	reading: Reading,
	pairs: readonly DrawnPair[],
) {
	settleFailed(state, reading, pairs);
	const judged = readablePairs(state, reading, pairs).flatMap(
		({ pair, a, b }) => {
			if (a === undefined || b === undefined) return [];
			if (a.trim() !== b.trim()) return [{ pair, a, b }];
			state.judgements.push({
				from: "settled",
				item: pair.id,
				reading: reading.key,
				value: 0.5,
				why: "the same output on both sides",
			});
			return [];
		},
	);
	const slug = slugOf(reading.key);
	chunks(judged, PAIRS_PER_FILE).forEach((chunk, at) => {
		const lots = chunk.map(sideByLot);
		const turned = lots.map((side) => (side === "a" ? "b" : "a"));
		for (const [order, firsts] of [
			[1, lots],
			[2, turned],
		] as const) {
			const path = join(
				state.asked.folder,
				`pairwise-${slug}-${at + 1}-${order}.txt`,
			);
			const answers = answersPathOf(path);
			const items = chunk.map(({ pair }, index) => ({
				id: blindId(),
				pair: pair.id,
				first: firsts[index] ?? "a",
			}));
			const cases = [
				...Map.groupBy(chunk.entries(), ([, each]) => each.pair.case),
			].map(
				([name, held]): CaseShown => ({
					name,
					replies: held.map(([index, each]) => {
						const { id = "", first } = items[index] ?? {};
						const [shownA, shownB] =
							first === "a" ? [each.a, each.b] : [each.b, each.a];
						return {
							id,
							lines: [
								["output A", shownA],
								["output B", shownB],
							],
						};
					}),
				}),
			);
			state.files.push({
				grader: "pairwise",
				path,
				answers,
				reading: reading.key,
				items,
			});
			state.texts.set(
				path,
				pairwiseFileOf(reading, cases, answers, state.asked.judge),
			);
		}
	});
}

function drawSingle(
	state: DrawState,
	reading: Reading,
	pairs: readonly DrawnPair[],
) {
	interface Output {
		id: string;
		of: DrawnPair;
		text: string;
		samples: string[];
	}
	const outputs = new Map<string, Output>();
	settleFailed(state, reading, pairs);
	for (const { pair, a, b } of readablePairs(state, reading, pairs))
		for (const [sample, text] of [
			[pair.a, a],
			[pair.b, b],
		] as const) {
			if (text === undefined) continue;
			const id = replyIdOf(reading.key, pair.case, text);
			const held = outputs.get(id) ?? { id, of: pair, text, samples: [] };
			if (!held.samples.includes(sample)) held.samples.push(sample);
			outputs.set(id, held);
		}
	const slug = slugOf(reading.key);
	const rounds = state.asked.a === state.asked.b ? [false, true] : [false];
	/** The cases in an order by lot, each one's outputs too. */
	const byLot = (held: readonly Output[]) =>
		shuffled([...Map.groupBy(held, (each) => each.of.case).values()]).map(
			(each) => shuffled(each),
		);
	// a case's outputs with one judge: a harsher one is as harsh on both versions
	packed(byLot([...outputs.values()]), OUTPUTS_PER_FILE).forEach(
		(drawn, at) => {
			for (const isAgain of rounds) {
				const chunk = isAgain ? byLot(drawn).flat() : drawn;
				const path = join(
					state.asked.folder,
					`single-${slug}-${at + 1}${isAgain ? "-again" : ""}.txt`,
				);
				const answers = answersPathOf(path);
				const cases = [...Map.groupBy(chunk, (each) => each.of.case)].map(
					([name, held]): CaseShown => ({
						name,
						replies: held.map((each) => ({
							id: each.id,
							lines: [["output", each.text]],
						})),
					}),
				);
				state.files.push({
					grader: "single",
					path,
					answers,
					reading: reading.key,
					...(isAgain ? { again: true as const } : {}),
					items: chunk.map(({ id, samples }) => ({ id, samples })),
				});
				state.texts.set(
					path,
					singleFileOf(reading, cases, answers, state.asked.judge),
				);
			}
		},
	);
}

function drawChecks(
	state: DrawState,
	reading: Reading,
	pairs: readonly DrawnPair[],
) {
	const ids = [...new Set(pairs.flatMap((pair) => [pair.a, pair.b]))];
	const samples = ids.flatMap((id) => state.byId.get(id) ?? []);
	for (const { id, failed } of samples)
		if (failed)
			state.judgements.push({
				from: "checks",
				item: id,
				reading: reading.key,
				value: 0,
				why: `failed: ${failed}`,
			});
	const { marks, failed } = marksOf(
		samples.filter((each) => !each.failed),
		reading.criterion.check ?? "",
		reading.nodes,
		state.asked.scripts,
	);
	if (failed) state.checksFailed.push(failed);
	for (const [item, mark] of marks)
		if (mark)
			state.judgements.push({
				from: "checks",
				item,
				reading: reading.key,
				value: mark.pass ? 1 : 0,
				...(mark.why ? { why: mark.why } : {}),
			});
}

const DRAW_BY_GRADER = {
	pairwise: drawPairwise,
	single: drawSingle,
	programmatic: drawChecks,
} as const;

/** The comparison of `asked.a` and `asked.b` on their samples, drawn whole. */
export function drawComparison(asked: DrawAsked): Drawn {
	const isSelfCheck = asked.a === asked.b;
	const pairs = drawnPairs(asked.samples.a, asked.samples.b, isSelfCheck);
	const state: DrawState = {
		asked,
		byId: new Map(
			[...asked.samples.a, ...asked.samples.b].map((sample) => [
				sample.id,
				sample,
			]),
		),
		files: [],
		texts: new Map(),
		readTexts: new Map(),
		judgements: [],
		leftOut: [],
		checksFailed: [],
	};
	for (const reading of readingsOf(asked.criteria))
		DRAW_BY_GRADER[reading.criterion.grader](state, reading, pairs);
	const failed = [
		...new Set(pairs.flatMap((pair) => [pair.a, pair.b])),
	].flatMap((sample) => {
		const why = state.byId.get(sample)?.failed;
		return why ? [{ sample, why }] : [];
	});
	return {
		setup: {
			experiment: asked.experiment,
			a: asked.a,
			b: asked.b,
			selfCheck: isSelfCheck,
			...(asked.set === "tuning" ? {} : { set: asked.set }),
			...asked.bar,
			winRateBy: "spread",
			...(asked.runs ? { runs: asked.runs } : {}),
			criteria: asked.criteria,
			...(asked.judge ? { judge: asked.judge } : {}),
			...(asked.reader ? { reader: asked.reader } : {}),
			...(asked.isChecksOnly ? { checksOnly: true as const } : {}),
			folder: asked.folder,
			pairs,
			files: state.files,
			...(failed.length ? { failed } : {}),
			leftOut: state.leftOut,
			checksFailed: state.checksFailed,
			readTexts: [...state.readTexts].flatMap(([sample, byText]) =>
				[...byText].map(([text, readings]) => ({ sample, readings, text })),
			),
			...(asked.olderLeftOut?.length
				? { olderLeftOut: asked.olderLeftOut }
				: {}),
		},
		judgements: state.judgements,
		texts: state.texts,
	};
}
