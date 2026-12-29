// The comparison an experiment needs of two versions, on the samples it has now: the one that stands when nothing it rests
// on changed, drawn again while no judge answered it, else a new one. What the experiment's judges already answered,
// handed out alike (the same question, the same outputs shown in the same order), is kept: a changed question or reader
// asks judges only about what it changed (T143).

import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { RubricCriterion } from "@graph-bench/contracts";
import { Cases } from "../cases";
import { selfCommand } from "../lib/self-command";
import type { VerbContext } from "../lib/verb-handler";
import {
	type ComparisonRecord,
	type DrawnPair,
	type JudgementRecord,
	type Records,
	type SampleRecord,
	versionNumbersOf,
} from "../records";
import {
	type AnsweredHandOuts,
	type DrawAsked,
	drawComparison,
	type Scripts,
} from "./comparison-draw";
import { answeredBy, judgesRead, pairsText } from "./comparison-state";
import { type AskedByWave, drawnPairs, leftAloneOf } from "./drawn-pairs";
import { recordedHandOutOf } from "./hand-outs";
import {
	answersIn,
	answersNameOf,
	holdsAnswers,
	isByJudge,
	judgeFilePartsOn,
	judgesFolderOf,
	writeJudgeFile,
} from "./judge-files";
import { replaysAskedAgain } from "./replays-judged";
import { verdictBarOf } from "./verdict-bar";

/** An experiment as its comparisons are judged: its questions, its versions, its cases by name. */
export interface JudgedExperiment {
	n: number;
	criteria: RubricCriterion[];
	/** The number of the questions in force: from 1, one more at each change. */
	rubric: number;
	versions: { name: string; original?: boolean }[];
	/** By case, how many replays a version is asked on those a comparison of `b` reads. */
	askedOn: (
		version: string,
		of: Pick<Sides, "b" | "isConfirming">,
	) => ReadonlyMap<string, number>;
	/** What each wave of `b` added, on the cases a comparison of it reads: the order its pairs are named in. */
	askedByWave?: (of: Pick<Sides, "b" | "isConfirming">) => AskedByWave;
	/** The cases a version was given by name before it drew them. */
	pickedBy?: (version: string) => readonly string[];
	references?: Record<string, unknown>;
	/** The samples it holds of a version. */
	samplesOf: (version: string) => SampleRecord[];
}

/** Two versions on the cases worked on, or on those that confirm `b`, with the samples there are of each. */
export interface Asked {
	isConfirming: boolean;
	experiment: JudgedExperiment;
	a: string;
	b: string;
	samples: { a: SampleRecord[]; b: SampleRecord[] };
}

type Context = Pick<VerbContext<Records>, "records">;

/** Two versions to compare; `isConfirming`: on the cases that confirm `b`, else on those worked on. */
export interface Sides {
	a: string;
	b: string;
	isConfirming?: boolean;
}

/** The cases two versions are compared on: those both are asked to run on. */
export function namesOn(experiment: JudgedExperiment, of: Sides): string[] {
	const onA = experiment.askedOn(of.a, of);
	return [...experiment.askedOn(of.b, of).keys()].filter((name) =>
		onA.has(name),
	);
}

export function askedOf(
	experiment: JudgedExperiment,
	{ a, b, isConfirming = false }: Sides,
): Asked {
	const wanted = experiment.askedOn(a, { b, isConfirming });
	// a version against itself is read where two replays were asked of it: others it has there are what confirms a version,
	// read apart
	const names = new Set(
		namesOn(experiment, { a, b, isConfirming }).filter(
			(name) => a !== b || (wanted.get(name) ?? 0) > 1,
		),
	);
	const on = (version: string) =>
		experiment.samplesOf(version).filter(({ caseName }) => names.has(caseName));
	const onA = on(a);
	return {
		isConfirming,
		experiment,
		a,
		b,
		samples: { a: onA, b: a === b ? onA : on(b) },
	};
}

/** What each case the samples are of counts as; a case no longer there counts alone. */
function threadsOf(records: Records, { experiment, samples: { a, b } }: Asked) {
	const names = [...new Set([...a, ...b].map(({ caseName }) => caseName))];
	const keys = Cases.threadsOf(Cases.named(records, experiment.n, names));
	return Object.fromEntries(
		names.map((name) => [name, keys.get(name) ?? name]),
	);
}

/** Each version's cases with no sample, or fewer than the experiment asks: a replay past the time limit, or not sent. */
function missingOf({
	experiment,
	samples,
	...sides
}: Asked): NonNullable<ComparisonRecord["setup"]["missing"]> {
	const { a, b } = sides;
	const names = namesOn(experiment, sides);
	return (a === b ? (["b"] as const) : (["a", "b"] as const)).flatMap(
		(side) => {
			const held = Map.groupBy(samples[side], (each) => each.caseName);
			const version = side === "a" ? a : b;
			const wanted = experiment.askedOn(version, sides);
			const n = Math.max(0, ...names.map((name) => wanted.get(name) ?? 0));
			const countOf = (name: string) => held.get(name)?.length ?? 0;
			const cases = names.filter((name) => !countOf(name));
			const short = names.filter(
				(name) => countOf(name) && countOf(name) < (wanted.get(name) ?? 0),
			);
			return cases.length || short.length
				? [{ version, cases, short, of: names.length, n }]
				: [];
		},
	);
}

const shaOf = (value: unknown) =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 12);

/**
 * T143: the hand-outs the experiment's judges answered whole, by what each was handed out as: the first answer stands.
 * Never another experiment's, nor one drawn before whole reads.
 */
function answeredHandOutsOf(
	records: Records,
	experiment: number,
): AnsweredHandOuts {
	const answered = new Map<string, { value: number; why?: string }>();
	for (const { n, setup } of records.comparisons.ofEver(experiment)) {
		if (setup.wholeReads !== true) continue;
		const said = new Map<string, JudgementRecord>();
		for (const each of [
			...records.comparisons.judgements(n),
			...setup.files.flatMap(answersIn),
		])
			if (isByJudge(each) && !said.has(`${each.from}\n${each.item}`))
				said.set(`${each.from}\n${each.item}`, each);
		// T143b: one drawn before T143 fingerprinted from what it recorded, where it recorded every input
		const recordedAs = recordedHandOutOf(setup, (id) =>
			records.samples.get(id),
		);
		for (const file of setup.files)
			for (const item of file.items) {
				const answer = said.get(`${answersNameOf(file)}\n${item.id}`);
				const as = item.handedOutAs ?? (answer && recordedAs(file, item));
				if (!answer || !as || answered.has(as)) continue;
				// a pick kept as the share of the output shown first
				const value =
					"first" in item && item.first === "b"
						? 1 - answer.value
						: answer.value;
				answered.set(as, {
					value,
					...(answer.why ? { why: answer.why } : {}),
				});
			}
	}
	return answered;
}

/** An experiment's own scripts: beside its file, or, by a bare name, in the bench's home. */
export function scriptsOf(records: Records, experiment: number): Scripts {
	const path = records.experiments.get(experiment)?.setup.file.path;
	return {
		recordsFolder: records.project.recordsFolder,
		...(path ? { beside: dirname(path) } : {}),
		self: selfCommand(),
	};
}

/** Beside the judges' folder, for whoever reads it (T55), never in it: it names the versions, which no judge is to know. */
const setupFileOf = (folder: string): string => `${folder}.md`;

const isWholeGraph = ({ samples }: Asked) =>
	[...samples.a, ...samples.b].some(
		({ store, nodes }) =>
			store !== undefined || nodes.some(({ isFinalState }) => isFinalState),
	);

/** What a question's judges read: its check, its reader, or the default reading, a whole graph's or a step's. */
function readingText(question: RubricCriterion, isWhole: boolean): string {
	if (question.check) return `the check ${question.check}`;
	if (question.reader) return `read through the reader ${question.reader}`;
	return isWhole
		? "the default reading: the state the run changed, then the store items the two runs read, then the store changes"
		: "the default reading: each step's last AI message, else its output";
}

/** The comparison's setup in a few lines: the two versions, its cases, each question with what its judges read. */
const setupText = (
	n: number,
	{ a, b, isConfirming, criteria, pairs }: ComparisonRecord["setup"],
	isWhole: boolean,
): string =>
	[
		`# compare-${n}: ${a} against ${b}, ${isConfirming ? "the cases that confirm it" : "the cases worked on"}, ${pairsText({ pairs: pairs.length, isItself: a === b })}`,
		"",
		...criteria.map(
			(each) =>
				`- ${each.name} (${answeredBy(each)}, ${each.nodes.join(", ")}): ${readingText(each, isWhole)}`,
		),
		"",
	].join("\n");

/** What a draw of the two is handed: their samples, the questions now, the answers the experiment's judges gave. */
function drawAskedOf(records: Records, asked: Asked, n: number): DrawAsked {
	const { experiment } = asked;
	const threads = threadsOf(records, asked);
	return {
		...asked,
		experiment: experiment.n,
		criteria: experiment.criteria,
		...(experiment.references
			? {
					references: {
						byCase: experiment.references,
						sha: shaOf(experiment.references),
					},
				}
			: {}),
		bar: verdictBarOf(records, { ...asked, cases: Object.keys(threads) }, n),
		threads,
		waves: experiment.askedByWave?.(asked) ?? [],
		picked: asked.isConfirming
			? []
			: (experiment.pickedBy?.(asked.b) ?? []).filter((name) => threads[name]),
		missing: missingOf(asked),
		folder: judgesFolderOf(records.project, n),
		scripts: scriptsOf(records, experiment.n),
		answered: answeredHandOutsOf(records, experiment.n),
	};
}

/**
 * T143: of a question's judgments a draw of the two now holds, those handed out to judges again; the others take the
 * answers of identical hand-outs. Drawn in memory: nothing is written.
 */
export function reaskOf(
	{ records }: Context,
	asked: Asked,
	question: RubricCriterion,
): {
	asked: number;
	of: number;
	replays: ReturnType<typeof replaysAskedAgain>;
} {
	const { setup } = drawComparison({
		...drawAskedOf(records, asked, 0),
		criteria: [question],
	});
	const itemsIn = (files: typeof setup.files) =>
		files.reduce((sum, file) => sum + file.items.length, 0);
	return {
		asked: itemsIn(setup.files.filter((file) => !file.reused)),
		of: itemsIn(setup.files),
		replays: replaysAskedAgain(setup),
	};
}

function drawnFor({ records }: Context, asked: Asked, n: number) {
	const { experiment } = asked;
	const drawn = drawComparison(drawAskedOf(records, asked, n));
	for (const { path } of drawn.setup.files) {
		const text = drawn.texts.get(path);
		if (text) writeJudgeFile(path, text);
	}
	mkdirSync(drawn.setup.folder, { recursive: true });
	writeFileSync(
		setupFileOf(drawn.setup.folder),
		// T16: the versions as `show` and the page name them, in the experiment's own numbering
		versionNumbersOf(records, records.experiments.get(experiment.n)).shown(
			setupText(n, drawn.setup, isWholeGraph(asked)),
		),
	);
	return drawn;
}

/** Pairs whatever they are named: drawn before a pair kept its name, a comparison keeps its own. */
const unnamed = (pairs: readonly DrawnPair[]) =>
	pairs.map(({ case: of, a, b }) => ({ case: of, a, b }));

/** Whether the comparison was drawn as it would be now: the same pairs, questions and references. */
function isAsDrawn(asked: Asked, { setup }: ComparisonRecord): boolean {
	const { a, b, samples, experiment } = asked;
	const { references } = experiment;
	return (
		// T49: judged before whole reads, it is asked again
		(setup.wholeReads === true || !setup.files.length) &&
		setup.rubric === experiment.rubric &&
		setup.references === (references && shaOf(references)) &&
		Bun.deepEquals(
			JSON.parse(JSON.stringify(experiment.criteria)),
			setup.criteria,
		) &&
		Bun.deepEquals(
			unnamed(drawnPairs(samples.a, samples.b, a === b)),
			unnamed(setup.pairs),
		) &&
		Bun.deepEquals(a === b ? leftAloneOf(samples.a) : [], setup.alone ?? [])
	);
}

/** Its judges answered: a file of its own holds answers, or one was recorded. A comparison so is never drawn again. */
const isAnswered = (records: Records, { n, setup }: ComparisonRecord) =>
	setup.files.some((file) => holdsAnswers(file.answers)) ||
	records.comparisons.judgements(n).some(isByJudge);

export const newestOf = (
	records: Records,
	{ experiment, a, b, isConfirming }: Asked,
) =>
	records.comparisons
		.of(experiment.n)
		.findLast(
			({ setup }) =>
				setup.a === a &&
				setup.b === b &&
				(setup.isConfirming ?? false) === isConfirming,
		);

/** The comparison of the two that stands: drawn as it would be now, its bar fixed then. */
export function standingOf(
	{ records }: Context,
	asked: Asked,
): ComparisonRecord | undefined {
	const newest = newestOf(records, asked);
	return newest && isAsDrawn(asked, newest) ? newest : undefined;
}

export function comparisonFor(
	context: Context,
	asked: Asked,
): ComparisonRecord {
	const { records } = context;
	const { experiment } = asked;
	const standing = standingOf(context, asked);
	if (standing) return standing;
	const open = newestOf(records, asked);
	if (open && !isAnswered(records, open)) {
		for (const file of open.setup.files)
			for (const part of judgeFilePartsOn(file.path))
				rmSync(part, { force: true });
		const { setup, judgements } = drawnFor(context, asked, open.n);
		records.comparisons.redraw(open.n, setup);
		records.comparisons.judged(open.n, judgements);
		return records.comparisons.get(open.n) as ComparisonRecord;
	}
	let judgements: ReturnType<typeof drawnFor>["judgements"] = [];
	const record = records.comparisons.add(experiment.n, (n) => {
		const drawn = drawnFor(context, asked, n);
		judgements = drawn.judgements;
		return drawn.setup;
	});
	records.comparisons.judged(record.n, judgements);
	judgesRead(records, record);
	return record;
}
