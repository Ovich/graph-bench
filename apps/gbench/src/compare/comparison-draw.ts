// A comparison drawn (node-replay §3 compare): its pairs, each reading's judge files (pairwise in both orders, each pair's
// side by lot; single graders once, twice in a self-check, in an order by lot), the programmatic checks run, two equal
// outputs settled as a tie. Writes nothing:
// the caller records the setup and writes the files.
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { ReadText, RubricCriterion } from "@graph-bench/contracts";
import { plural } from "../lib/plural";
import type {
	ComparisonSetup,
	DrawnPair,
	JudgeFileRecord,
	JudgementRecord,
	SampleRecord,
	ScriptPlaces,
} from "../records";
import { shuffled, sideByLot } from "./by-lot";
import { type CheckMark, isBuiltIn, marksOf } from "./checks";
import {
	type AskedByWave,
	drawnPairs,
	leftAloneOf,
	withItself,
} from "./drawn-pairs";
import { handedOutAsOf, replyIdOf, shownLinesOf } from "./hand-outs";
import {
	answersNameOf,
	answersPathOf,
	type CaseShown,
	JUDGE_FILE_MOST_BYTES,
	pairwiseFileOf,
	shownBytesOf,
	singleFileOf,
	slugOf,
} from "./judge-files";
import {
	EMPTY_SHOWN,
	heldIn,
	isEmptyText,
	samplesReadInForm,
} from "./sample-reading";
import { storeReadText } from "./store-view";
import type { verdictBarOf } from "./verdict-bar";

/** Pairs a pairwise file holds at most, outputs a single grader's: with the sides by lot, smaller files gain 1 to 2 points. */
const PAIRS_PER_FILE = 20;
const OUTPUTS_PER_FILE = 30;

/** Where an experiment's readers and checks are, and what runs them. */
export type Scripts = ScriptPlaces & { self: readonly string[] };

/**
 * T143: what the experiment's judges already answered, by hand-out: a pairwise pick as the share of the output shown first
 * (A), a grade or a yes (1) or no (0) as given, with its why.
 */
export type AnsweredHandOuts = ReadonlyMap<
	string,
	{ value: number; why?: string }
>;

export interface DrawAsked {
	experiment: number;
	/** On the cases that confirm `b`, else on those worked on. */
	isConfirming: boolean;
	a: string;
	b: string;
	criteria: RubricCriterion[];
	/** What a good answer holds, by case, for the checks alone; its fingerprint. */
	references?: { byCase: Record<string, unknown>; sha: string };
	/** How sure its verdicts must be. */
	bar: ReturnType<typeof verdictBarOf>;
	/** What each case counts as; those of them picked by name. */
	threads: Record<string, string>;
	picked?: readonly string[];
	/** What each wave of `b` added: the order its pairs are named in. */
	waves?: AskedByWave;
	/** Each version's cases with no sample, or fewer than asked for. */
	missing?: ComparisonSetup["missing"];
	folder: string;
	samples: { a: SampleRecord[]; b: SampleRecord[] };
	scripts: Scripts;
	/** The experiment's hand-outs already answered (T143): one handed out alike again takes that answer. */
	answered?: AnsweredHandOuts;
}

export interface Drawn {
	setup: ComparisonSetup;
	/** The checks' marks and the ties two equal outputs settle. */
	judgements: JudgementRecord[];
	/** Each judge file's text, by path. */
	texts: Map<string, string>;
}

/**
 * Groups kept whole, as many a file as `most` items and `room` bytes hold (T49); a group no file holds is spread over files
 * of its own, one item at least each (a single item over `room` is split into parts when written).
 */
function packedBySize<T>(
	groups: readonly T[][],
	bytesOf: (item: T) => number,
	room: number,
	most: number,
): T[][] {
	const files: { items: T[]; bytes: number }[] = [];
	const fits = (
		file: { items: T[]; bytes: number } | undefined,
		items: T[],
		bytes: number,
	) =>
		file !== undefined &&
		file.items.length + items.length <= most &&
		file.bytes + bytes <= room;
	for (const group of groups) {
		const bytes = group.reduce((sum, item) => sum + bytesOf(item), 0);
		const last = files.at(-1);
		if (fits(last, group, bytes) && last) {
			last.items.push(...group);
			last.bytes += bytes;
		} else if (fits({ items: [], bytes: 0 }, group, bytes))
			files.push({ items: [...group], bytes });
		else
			for (const item of group) {
				const open = files.at(-1);
				const itemBytes = bytesOf(item);
				if (fits(open, [item], itemBytes) && open) {
					open.items.push(item);
					open.bytes += itemBytes;
				} else files.push({ items: [item], bytes: itemBytes });
			}
	}
	return files.map((file) => file.items);
}

/** The bytes a file of `question` takes before its outputs. */
const headBytesOf = (question: RubricCriterion, answers: string): number =>
	Buffer.byteLength(
		question.grader === "pairwise"
			? pairwiseFileOf(question, [], answers)
			: singleFileOf(question, [], answers),
	) + 200;

/** The grade of a sample that failed: there is no output to read. */
const LOWEST_GRADE = 1;

const blindId = () => `p-${randomBytes(4).toString("hex")}`;

/** The file record of a reading's items whose answers are taken from identical hand-outs (T143): never written. */
function reusedFileOf(state: DrawState, stem: string) {
	const path = join(state.asked.folder, `${stem}-reused.txt`);
	const answers = answersPathOf(path);
	return { path, answers, from: answersNameOf({ answers }) };
}

/** What every file of a draw shares: the folder, the samples by id, the texts read and what was left out. */
interface DrawState {
	asked: DrawAsked;
	byId: Map<string, SampleRecord>;
	files: JudgeFileRecord[];
	texts: Map<string, string>;
	/** Each sample's texts as read, by what they are and what they say, the readings that read each (GUI-2: the page shows what the judges read). */
	readTexts: Map<string, Map<string, ReadText>>;
	/** Each pair's store read as shown, by pair id. */
	storeReads: Map<string, string>;
	judgements: JudgementRecord[];
	leftOut: ComparisonSetup["leftOut"];
	checksFailed: string[];
	silent: NonNullable<ComparisonSetup["silent"]>;
	/** The samples that count as failed, on one reading or, their run failed, on all. */
	failed: NonNullable<ComparisonSetup["failed"]>;
}

function keepReadText(
	state: DrawState,
	sample: string,
	reading: string,
	{ text, form }: Pick<ReadText, "text" | "form">,
) {
	const bySample = state.readTexts.get(sample) ?? new Map<string, ReadText>();
	state.readTexts.set(sample, bySample);
	const as = `${form ?? ""}\n${text}`;
	const read = bySample.get(as) ?? {
		readings: [],
		text,
		...(form ? { form } : {}),
	};
	if (!read.readings.includes(reading)) read.readings.push(reading);
	bySample.set(as, read);
}

/** What a sample gives a reading, and how its output is empty where it is, or why it gives nothing a judge or a check can read. */
type Given<T> = { is: T; empty?: string } | { nothing: string };

/**
 * Whether a question's reader or check, `by`, found nothing in any output of one version, though they hold something: a new
 * shape it can't read is no worse answer, so the question gets no verdict (runs-cases-waves#D11), and it is said.
 */
function isSilentOn(
	state: DrawState,
	question: RubricCriterion,
	pairs: readonly DrawnPair[],
	by: string,
	givenOf: (sample: string) => Given<unknown>,
): boolean {
	const { a, b } = state.asked;
	const found = (["a", "b"] as const).flatMap((side) => {
		const samples = [...new Set(pairs.map((pair) => pair[side]))].flatMap(
			(id) => {
				const sample = state.byId.get(id);
				return sample && !sample.failed ? sample : [];
			},
		);
		const holding = samples.filter(
			(sample) => !isEmptyText(heldIn(sample, question.nodes)),
		);
		const nothings = holding.flatMap(({ id }) => {
			const given = givenOf(id);
			return "nothing" in given ? [given.nothing] : (given.empty ?? []);
		});
		return holding.length && nothings.length === holding.length
			? [{ version: side === "a" ? a : b, why: nothings[0] }]
			: [];
	});
	const [first] = found;
	if (!first) return false;
	state.silent.push({
		reading: question.name,
		why: `${by} finds nothing in any output of ${[...new Set(found.map(({ version }) => version))].join(" and ")}, though they hold something (${first.why})`,
	});
	return true;
}

/**
 * The pairs of a reading with what each side gave. An output that is empty is judged as it is, on either side
 * (runs-cases-waves#D11). Where the other side answered, a version that gave nothing counts as the worst there is, no
 * judge asked: its run failed, the reader leaves it out, the check breaks on it. Where the first gave nothing either, or
 * nothing without failing, or both are empty, the pair proves nothing: it is out, and said.
 */
function givenPairs<T>(
	state: DrawState,
	question: RubricCriterion,
	pairs: readonly DrawnPair[],
	givenOf: (sample: SampleRecord) => Given<T>,
): { pair: DrawnPair; a?: T; b?: T }[] {
	const isSelfCheck = state.asked.a === state.asked.b;
	const { grader } = question;
	const gaveOf = (id: string) => {
		const sample = state.byId.get(id);
		const given: Given<T> = !sample
			? { nothing: "no replay" }
			: sample.failed
				? { nothing: sample.failed }
				: givenOf(sample);
		return { id, given, isCrash: Boolean(sample?.failed) };
	};
	const worst = (
		pair: DrawnPair,
		side: "a" | "b",
		{ id, isCrash }: { id: string; isCrash: boolean },
		why: string,
	) => {
		if (!isCrash)
			state.failed.push({ sample: id, why, reading: question.name });
		state.judgements.push({
			from: grader === "programmatic" ? "checks" : "failed",
			item: grader === "pairwise" ? pair.id : id,
			reading: question.name,
			value:
				grader === "pairwise"
					? Number(side === "b")
					: grader === "single"
						? LOWEST_GRADE
						: 0,
			why: `failed: ${why}`,
		});
	};
	return pairs.flatMap((pair) => {
		const [a, b] = [gaveOf(pair.a), gaveOf(pair.b)];
		if ("is" in a.given && "is" in b.given && a.given.empty && b.given.empty) {
			state.leftOut.push(
				{ sample: a.id, reading: question.name, why: a.given.empty },
				{ sample: b.id, reading: question.name, why: b.given.empty },
			);
			return [];
		}
		if ("is" in a.given && "is" in b.given)
			return [{ pair, a: a.given.is, b: b.given.is }];
		const bad = "nothing" in a.given ? a : b;
		if (
			("nothing" in a.given && "nothing" in b.given) ||
			(!bad.isCrash && (bad === a || isSelfCheck))
		) {
			for (const { id, given } of [a, b])
				if ("nothing" in given)
					state.leftOut.push({
						sample: id,
						reading: question.name,
						why: given.nothing,
					});
			return [];
		}
		if ("nothing" in a.given) worst(pair, "a", a, a.given.nothing);
		if ("nothing" in b.given) worst(pair, "b", b, b.given.nothing);
		return [
			{
				pair,
				...("is" in a.given ? { a: a.given.is } : {}),
				...("is" in b.given ? { b: b.given.is } : {}),
			},
		];
	});
}

/** The pairs of a reading, each side's text as its judges read it. */
function readablePairs(
	state: DrawState,
	question: RubricCriterion,
	pairs: readonly DrawnPair[],
	alone: readonly DrawnPair[] = [],
) {
	const read = samplesReadInForm(
		[
			...new Set([...pairs, ...alone].flatMap((pair) => [pair.a, pair.b])),
		].flatMap((id) => {
			const sample = state.byId.get(id);
			return sample && !sample.failed ? sample : [];
		}),
		question.nodes,
		{ ...state.asked.scripts, name: question.reader },
	);
	const givenOf = (id: string): Given<string> => {
		const its = read.get(id) ?? { leftOut: "no replay" };
		if ("leftOut" in its)
			// with no reader, a step that gave no output on this case
			return question.reader
				? { nothing: its.leftOut }
				: { is: EMPTY_SHOWN, empty: its.leftOut };
		const { text } = its;
		return {
			is: text.trim() ? text : EMPTY_SHOWN,
			...(isEmptyText(text) ? { empty: "an empty output" } : {}),
		};
	};
	if (
		question.reader &&
		isSilentOn(state, question, pairs, `the reader ${question.reader}`, givenOf)
	)
		return [];
	const given = givenPairs(state, question, [...pairs, ...alone], ({ id }) =>
		givenOf(id),
	);
	const keep = (sample: string, text: string | undefined) => {
		if (text !== undefined)
			keepReadText(state, sample, question.name, { ...read.get(sample), text });
	};
	for (const { pair, a, b } of given) {
		keep(pair.a, a);
		keep(pair.b, b);
	}
	return given;
}

/**
 * What a pair's runs read of their store, shown once before its outputs (T55): with the default reading only, a reader
 * reads `store` itself. A judge of "nothing invented" checks an output against it.
 */
const storeReadOfPair = (
	state: DrawState,
	question: RubricCriterion,
	{ id, a, b }: DrawnPair,
): [string, string][] => {
	const read =
		!question.reader &&
		storeReadText([a, b].map((each) => state.byId.get(each)?.store));
	if (read) state.storeReads.set(id, read);
	return read ? [["store read", read]] : [];
};

const readBytesOf = (read: readonly [string, string][]) =>
	read.reduce((sum, [, text]) => sum + shownBytesOf(text), 0);

function drawPairwise(
	state: DrawState,
	question: RubricCriterion,
	pairs: readonly DrawnPair[],
) {
	const judged = readablePairs(state, question, pairs).flatMap(
		({ pair, a, b }) => {
			if (a === undefined || b === undefined) return [];
			if (a.trim() !== b.trim())
				return [{ pair, a, b, read: storeReadOfPair(state, question, pair) }];
			state.judgements.push({
				from: "settled",
				item: pair.id,
				reading: question.name,
				value: 0.5,
				why: "the same output on both sides",
			});
			return [];
		},
	);
	const slug = slugOf(question.name);
	const answered = state.asked.answered ?? new Map();
	// T143: each pair as shown either way round; one answered both ways takes those answers
	const shownBoth = judged.map((each) => {
		const shown = (first: string, second: string) =>
			handedOutAsOf(
				question,
				each.pair.case,
				shownLinesOf(each.read, [first, second]),
			);
		return {
			...each,
			as: { a: shown(each.a, each.b), b: shown(each.b, each.a) },
		};
	});
	const isAnsweredBoth = ({ as }: (typeof shownBoth)[number]) =>
		answered.has(as.a) && answered.has(as.b);
	const reused = shownBoth.filter(isAnsweredBoth);
	if (reused.length) {
		const { path, answers, from } = reusedFileOf(state, `pairwise-${slug}`);
		const items = reused.flatMap(({ pair, as }) =>
			(["a", "b"] as const).map((first) => {
				const id = blindId();
				const { value = 0.5, why } = answered.get(as[first]) ?? {};
				state.judgements.push({
					from,
					item: id,
					reading: question.name,
					value: first === "a" ? value : 1 - value,
					...(why ? { why } : {}),
				});
				return { id, pair: pair.id, first, handedOutAs: as[first] };
			}),
		);
		state.files.push({
			grader: "pairwise",
			path,
			answers,
			reading: question.name,
			reused: true,
			items,
		});
	}
	const room =
		JUDGE_FILE_MOST_BYTES -
		headBytesOf(
			question,
			join(state.asked.folder, `pairwise-${slug}-1-1.jsonl`),
		);
	packedBySize(
		shownBoth.filter((each) => !isAnsweredBoth(each)).map((each) => [each]),
		({ a, b, read }) =>
			shownBytesOf(a) + shownBytesOf(b) + readBytesOf(read) + 40,
		room,
		PAIRS_PER_FILE,
	).forEach((chunk, at) => {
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
			const items = chunk.map(({ pair, as }, index) => {
				const first = firsts[index] ?? "a";
				return { id: blindId(), pair: pair.id, first, handedOutAs: as[first] };
			});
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
							lines: shownLinesOf(each.read, [shownA, shownB]),
						};
					}),
				}),
			);
			state.files.push({
				grader: "pairwise",
				path,
				answers,
				reading: question.name,
				items,
			});
			state.texts.set(path, pairwiseFileOf(question, cases, answers));
		}
	});
}

function drawSingle(
	state: DrawState,
	question: RubricCriterion,
	pairs: readonly DrawnPair[],
	alone: readonly DrawnPair[],
) {
	interface Output {
		id: string;
		of: DrawnPair;
		text: string;
		samples: string[];
		read: [string, string][];
		/** One left alone is read once: only what stands beside another is read again, for how steady its judges are. */
		isReadAgain: boolean;
	}
	const outputs = new Map<string, Output>();
	for (const { pair, a, b } of readablePairs(state, question, pairs, alone))
		for (const [sample, text] of [
			[pair.a, a],
			[pair.b, b],
		] as const) {
			if (text === undefined) continue;
			const id = replyIdOf(question.name, pair.case, text);
			const held = outputs.get(id) ?? {
				id,
				of: pair,
				text,
				samples: [],
				read: storeReadOfPair(state, question, pair),
				isReadAgain: false,
			};
			held.isReadAgain ||= !alone.includes(pair);
			if (!held.samples.includes(sample)) held.samples.push(sample);
			outputs.set(id, held);
		}
	const slug = slugOf(question.name);
	const rounds = state.asked.a === state.asked.b ? [false, true] : [false];
	/** The cases in an order by lot, each one's outputs too. */
	const byLot = (held: readonly Output[]) =>
		shuffled([...Map.groupBy(held, (each) => each.of.case).values()]).map(
			(each) => shuffled(each),
		);
	const answered = state.asked.answered ?? new Map();
	const shownAs = (each: Output, isAgain: boolean) =>
		handedOutAsOf(
			question,
			each.of.case,
			shownLinesOf(each.read, [each.text]),
			isAgain,
		);
	const isReused = (each: Output, isAgain: boolean) =>
		answered.has(shownAs(each, isAgain));
	const isIn = (each: Output, isAgain: boolean) => !isAgain || each.isReadAgain;
	const kind = {
		grader: "single" as const,
		reading: question.name,
		...(question.grader === "yes or no" ? { isYesOrNo: true as const } : {}),
	};
	// T143: an output graded alike before, in the same round, takes that grade
	for (const isAgain of rounds) {
		const reused = [...outputs.values()].filter(
			(each) => isIn(each, isAgain) && isReused(each, isAgain),
		);
		if (!reused.length) continue;
		const { path, answers, from } = reusedFileOf(
			state,
			`single-${slug}${isAgain ? "-again" : ""}`,
		);
		for (const each of reused) {
			const { value = 0, why } = answered.get(shownAs(each, isAgain)) ?? {};
			state.judgements.push({
				from,
				item: each.id,
				reading: question.name,
				value,
				...(why ? { why } : {}),
			});
		}
		state.files.push({
			...kind,
			path,
			answers,
			...(isAgain ? { again: true as const } : {}),
			reused: true,
			items: reused.map((each) => ({
				id: each.id,
				samples: each.samples,
				handedOutAs: shownAs(each, isAgain),
			})),
		});
	}
	// a case's outputs with one judge: a harsher one is as harsh on both versions
	const room =
		JUDGE_FILE_MOST_BYTES -
		headBytesOf(question, join(state.asked.folder, `single-${slug}-1.jsonl`));
	packedBySize(
		byLot(
			[...outputs.values()].filter((each) =>
				rounds.some(
					(isAgain) => isIn(each, isAgain) && !isReused(each, isAgain),
				),
			),
		),
		(each) => shownBytesOf(each.text) + readBytesOf(each.read),
		room,
		OUTPUTS_PER_FILE,
	).forEach((drawn, at) => {
		for (const isAgain of rounds) {
			const asked = drawn.filter(
				(each) => isIn(each, isAgain) && !isReused(each, isAgain),
			);
			if (!asked.length) continue;
			const chunk = isAgain ? byLot(asked).flat() : asked;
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
						lines: shownLinesOf(each.read, [each.text]),
					})),
				}),
			);
			state.files.push({
				...kind,
				path,
				answers,
				...(isAgain ? { again: true as const } : {}),
				items: chunk.map((each) => ({
					id: each.id,
					samples: each.samples,
					handedOutAs: shownAs(each, isAgain),
				})),
			});
			state.texts.set(path, singleFileOf(question, cases, answers));
		}
	});
}

function drawChecks(
	state: DrawState,
	question: RubricCriterion,
	pairs: readonly DrawnPair[],
	alone: readonly DrawnPair[],
) {
	const idsOf = (side: "a" | "b") => new Set(pairs.map((pair) => pair[side]));
	const check = question.check ?? "";
	const { marks, failed } = marksOf(
		[
			...idsOf("a")
				.union(idsOf("b"))
				.union(new Set(alone.map((each) => each.a))),
		].flatMap((id) => {
			const sample = state.byId.get(id);
			return sample && !sample.failed ? sample : [];
		}),
		check,
		question.nodes,
		{ ...state.asked.scripts, references: state.asked.references?.byCase },
	);
	// a check that breaks on the first version too is a broken check
	const broke = [...idsOf("a")].flatMap((id) => {
		const mark = marks.get(id);
		return typeof mark === "string" ? [mark] : [];
	});
	if (failed || broke.length)
		state.checksFailed.push(
			failed ?? `${broke[0]} (${plural(broke.length, "replay")})`,
		);
	const givenOf = (id: string): Given<CheckMark> => {
		const mark = marks.get(id);
		return mark && typeof mark === "object"
			? { is: mark }
			: { nothing: mark ?? failed ?? "nothing for the check to read" };
	};
	if (
		!failed &&
		isSilentOn(state, question, pairs, `the check ${check}`, givenOf)
	)
		return;
	for (const { pair, ...sides } of givenPairs(
		state,
		question,
		[...pairs, ...alone],
		(sample) => ({
			...givenOf(sample.id),
			// a check of the project's says itself what an empty output is worth
			...(isBuiltIn(check) && isEmptyText(heldIn(sample, question.nodes))
				? { empty: "an empty output" }
				: {}),
		}),
	))
		for (const side of pair.a === pair.b
			? (["a"] as const)
			: (["a", "b"] as const)) {
			const mark = sides[side];
			if (mark)
				state.judgements.push({
					from: "checks",
					item: pair[side],
					reading: question.name,
					value: mark.value,
					...(mark.why ? { why: mark.why } : {}),
				});
		}
}

const DRAW_BY_GRADER = {
	pairwise: drawPairwise,
	single: drawSingle,
	"yes or no": drawSingle,
	programmatic: drawChecks,
} as const;

/** The comparison of `asked.a` and `asked.b` on their samples, drawn whole. */
export function drawComparison(asked: DrawAsked): Drawn {
	const isSelfCheck = asked.a === asked.b;
	const pairs = drawnPairs(
		asked.samples.a,
		asked.samples.b,
		isSelfCheck,
		asked.waves,
	);
	const alone = isSelfCheck ? leftAloneOf(asked.samples.a) : [];
	const byId = new Map(
		[...asked.samples.a, ...asked.samples.b].map((each) => [each.id, each]),
	);
	const state: DrawState = {
		asked,
		byId,
		files: [],
		texts: new Map(),
		readTexts: new Map(),
		storeReads: new Map(),
		judgements: [],
		leftOut: [],
		checksFailed: [],
		silent: [],
		failed: pairs.flatMap(({ a, b }) =>
			[a, b].flatMap((sample) => {
				const why = byId.get(sample)?.failed;
				return why ? [{ sample, why }] : [];
			}),
		),
	};
	for (const question of asked.criteria)
		DRAW_BY_GRADER[question.grader](
			state,
			question,
			pairs,
			alone.map(withItself),
		);
	return {
		setup: {
			experiment: asked.experiment,
			a: asked.a,
			b: asked.b,
			selfCheck: isSelfCheck,
			...(asked.isConfirming ? { isConfirming: true as const } : {}),
			...asked.bar,
			threads: asked.threads,
			...(asked.picked?.length ? { picked: [...asked.picked] } : {}),
			criteria: asked.criteria,
			...(asked.references ? { references: asked.references.sha } : {}),
			folder: asked.folder,
			pairs,
			...(alone.length ? { alone } : {}),
			files: state.files,
			...(state.failed.length ? { failed: state.failed } : {}),
			...(asked.missing?.length ? { missing: asked.missing } : {}),
			leftOut: state.leftOut,
			wholeReads: true,
			checksFailed: state.checksFailed,
			...(state.silent.length ? { silent: state.silent } : {}),
			readTexts: [...state.readTexts].flatMap(([sample, byText]) =>
				[...byText.values()].map((read) => ({ sample, ...read })),
			),
			...(state.storeReads.size
				? {
						storeReads: [...state.storeReads].map(([pair, text]) => ({
							pair,
							text,
						})),
					}
				: {}),
		},
		judgements: state.judgements,
		texts: state.texts,
	};
}
