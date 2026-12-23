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
import { judgesRead } from "./comparison-state";
import { drawnPairs } from "./drawn-pairs";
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
import { verdictBarOf } from "./verdict-bar";

/** An experiment as its comparisons are judged: its questions, its versions, its cases by name. */
export interface JudgedExperiment {
	n: number;
	criteria: RubricCriterion[];
	/** The number of the questions in force: from 1, one more at each change. */
	rubric: number;
	versions: { name: string; original?: boolean }[];
	cases: { tuning: string[]; test?: string[] };
	/** Cases it has not run on are there to confirm a version on: a result need not stand against every version tried. */
	isConfirmable?: boolean;
	/** By case, how many replays a version is asked on those a comparison reads; all its cases, `replays` each, when not said. */
	askedOn?: (
		version: string,
		of: { b: string; set?: "test" | "fresh" },
	) => ReadonlyMap<string, number>;
	references?: Record<string, unknown>;
	/** How many samples a case it asks of each version. */
	replays: number;
	/** The samples it holds of a version; `isFresh`: those made to confirm it on cases worked on, else the others. */
	samplesOf: (version: string, isFresh: boolean) => SampleRecord[];
}

/** Which of the experiment's cases a comparison reads. */
export type CaseSet = "tuning" | "test" | "fresh";

/** Two versions on one set of cases, with the samples there are of each. */
export interface Asked {
	set: CaseSet;
	experiment: JudgedExperiment;
	a: string;
	b: string;
	samples: { a: SampleRecord[]; b: SampleRecord[] };
}

type Context = Pick<VerbContext<Records>, "records">;

interface Sides {
	a: string;
	b: string;
	set?: CaseSet;
}

/** By case, how many replays one side of a comparison is asked. */
function askedOn(
	{ cases, replays, askedOn: asked }: JudgedExperiment,
	version: string,
	{ b, set = "tuning" }: Sides,
): ReadonlyMap<string, number> {
	if (asked) return asked(version, { b, ...(set === "tuning" ? {} : { set }) });
	return new Map(
		(set === "test" ? (cases.test ?? []) : cases.tuning).map((name) => [
			name,
			replays,
		]),
	);
}

/** The cases two versions are compared on: those both are asked to run on. */
export function namesOn(experiment: JudgedExperiment, of: Sides): string[] {
	const onA = askedOn(experiment, of.a, of);
	return [...askedOn(experiment, of.b, of).keys()].filter((name) =>
		onA.has(name),
	);
}

export function askedOf(
	{ records }: Context,
	experiment: JudgedExperiment,
	{ a, b, set = "tuning" }: Sides,
): Asked {
	const names = new Set(namesOn(experiment, { a, b, set }));
	const read =
		set === "fresh" ? records.comparisons.readSamples(experiment.n) : new Set();
	const on = (version: string) =>
		experiment
			.samplesOf(version, set === "fresh")
			.filter(({ id, caseName }) => names.has(caseName) && !read.has(id));
	const onA = on(a);
	return {
		set,
		experiment,
		a,
		b,
		samples: { a: onA, b: a === b ? onA : on(b) },
	};
}

/** What each case the samples are of counts as; a case no longer there counts alone. */
function threadsOf(records: Records, { a, b }: Asked["samples"]) {
	const names = [...new Set([...a, ...b].map(({ caseName }) => caseName))];
	const keys = Cases.threadsOf(
		names.flatMap((name) => records.cases.get(name) ?? []),
	);
	return Object.fromEntries(
		names.map((name) => [name, keys.get(name) ?? name]),
	);
}

/** Each version's cases with no sample on the set, or fewer than the experiment asks: a replay past the time limit, or not sent. */
function missingOf({
	experiment,
	set,
	a,
	b,
	samples,
}: Asked): NonNullable<ComparisonRecord["setup"]["missing"]> {
	const names = namesOn(experiment, { a, b, set });
	return (a === b ? (["b"] as const) : (["a", "b"] as const)).flatMap(
		(side) => {
			const held = Map.groupBy(samples[side], (each) => each.caseName);
			const version = side === "a" ? a : b;
			const wanted = askedOn(experiment, version, { a, b, set });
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

/** The replays of each version that ran past the time limit on this set. */
function tooLongOf(
	records: Records,
	{ experiment, set, a, b }: Asked,
): NonNullable<ComparisonRecord["setup"]["tooLong"]> {
	const { tooLong = {} } = records.experiments.get(experiment.n)?.setup ?? {};
	return [...new Set([a, b])].flatMap((version) => {
		const replays = tooLong[`${set}/${version}`];
		return replays ? [{ version, replays }] : [];
	});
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
	for (const { n, setup } of records.comparisons.of(experiment)) {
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

/** Beside the hand-outs, for whoever reads the folder (T55): never handed to a judge, which reads `.txt` files. */
const SETUP_FILE = "comparison.md";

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
		? "the default reading: the state the run changed, then the store items the pair's runs read, then the store changes"
		: "the default reading: each node's last AI message, else its output";
}

/** The comparison's setup in a few lines: the two versions, its cases, each question with what its judges read. */
const setupText = (
	n: number,
	{ a, b, set, criteria, pairs }: ComparisonRecord["setup"],
	isWhole: boolean,
): string =>
	[
		`# compare-${n}: ${a} against ${b}, ${set ?? "tuning"} cases, ${pairs.length} pairs`,
		"",
		...criteria.map(
			(each) =>
				`- ${each.name} (${each.grader}, nodes ${each.nodes.join(", ")}): ${readingText(each, isWhole)}`,
		),
		"",
	].join("\n");

/** What a draw of the two is handed: their samples, the questions now, the answers the experiment's judges gave. */
function drawAskedOf(records: Records, asked: Asked, n: number): DrawAsked {
	const { experiment } = asked;
	const threads = threadsOf(records, asked.samples);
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
		missing: missingOf(asked),
		tooLong: tooLongOf(records, asked),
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
): { asked: number; of: number } {
	const { setup } = drawComparison({
		...drawAskedOf(records, asked, 0),
		criteria: [question],
	});
	const itemsIn = (files: typeof setup.files) =>
		files.reduce((sum, file) => sum + file.items.length, 0);
	return {
		asked: itemsIn(setup.files.filter((file) => !file.reused)),
		of: itemsIn(setup.files),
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
		join(drawn.setup.folder, SETUP_FILE),
		// T16: the versions as `show` and the page name them, in the experiment's own numbering
		versionNumbersOf(records, records.experiments.get(experiment.n)).shown(
			setupText(n, drawn.setup, isWholeGraph(asked)),
		),
	);
	return drawn;
}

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
		Bun.deepEquals(drawnPairs(samples.a, samples.b, a === b), setup.pairs)
	);
}

/** Its judges answered: a file of its own holds answers, or one was recorded. A comparison so is never drawn again. */
const isAnswered = (records: Records, { n, setup }: ComparisonRecord) =>
	setup.files.some((file) => holdsAnswers(file.answers)) ||
	records.comparisons.judgements(n).some(isByJudge);

export const newestOf = (records: Records, { experiment, a, b, set }: Asked) =>
	records.comparisons
		.of(experiment.n)
		.findLast(
			({ setup }) =>
				setup.a === a && setup.b === b && (setup.set ?? "tuning") === set,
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
