// `bun run page:wait [--against <ref>] [--records <path>]` (dev tooling, never shipped): how long a small request of the page
// waits while an agent runs graphs and replays an experiment, with no page open, with one elsewhere, with one on that
// experiment; how long the agent's own commands take meanwhile; and, the bench just started, the page's first look: its
// state, its list of experiments, and what a small request waits behind them. A stand-in for the models, a small request every
// 50 ms, on records it makes or on a copy of those given. Exit 1 where a small request waited over the bar with a page
// open, where a command is slower than the other build's, and where a step was not done.
//   --against <ref>      the build whose commands are not to be beaten: the same lines typed on both, in turn, no page open
//   --ref <ref>          another build measured, so before and after come from one tool
//   --records <path>     a records.sqlite, or the folder it is in; read, never written
//   --project <folder>   the repository those records are of; cloned. Without it the versions stand on one commit, and
//                        the experiment's file is written from the records, the programs it named left out
//   --exp <n>            the experiment replayed: a whole graph's, open; else the newest such
import { Database } from "bun:sqlite";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { git } from "../../apps/gbench/src/lib/git-fixture";
import {
	type Bench,
	benchStarted,
	buildOf,
	type Place,
	recordsFolderOf,
	removeScratch,
	STAND_IN_PORT,
	scratchFolder,
	snapshotOf,
	standInPortFree,
	standInServed,
} from "./bench";
import { commandsCompared, type Line } from "./commands-compared";
import {
	generatedPlace,
	QUESTION,
	SEED_FILE,
	standInSettled,
} from "./generated-place";
import { givenPlace } from "./given-place";
import {
	type FirstAnswers,
	type OpenPage,
	pageOpened,
	type Watched,
} from "./open-page";
import { projectMadeUp } from "./project-missing";
import { type Waits, waitsBetween, waitsWatched } from "./small-requests";

const REPLAYED_FOR_MS = 40_000;
/** Between two steps: what one left to do is over, and told apart from the next. */
const PAUSE_MS = 4_000;
const SHOWN_TIMES = 5;
/** What a small request may wait with a page open, in any step. */
const BAR = { ninetyFifth: 100, longest: 500 };
/** Of the experiments made: how many were worked on for days. */
const LONG_ONES = 2;

/** What the steps work on: the experiment replayed, and the runs that fill its cases. */
interface Subject {
	exp: string;
	graph: string;
	/** `<case>=<graph>/<run>`, each. */
	fills: string[];
	/** The first case, by its own run and by another: each in turn writes. */
	refills: string[];
}

function subjectIn(place: Place, asked: string | undefined): Subject {
	const records = new Database(join(recordsFolderOf(place), "records.sqlite"), {
		readonly: true,
	});
	try {
		const found = records
			.query<{ n: number; graph: string }, [number | null]>(
				`SELECT n, json_extract(setup, '$.file.read.workOn.graph') AS graph FROM experiments
				WHERE state = 'running' AND json_extract(setup, '$.file.read.workOn.step') IS NULL AND n = COALESCE(?, n)
				ORDER BY n DESC LIMIT 1`,
			)
			.get(asked ? Number(asked) : null);
		if (!found)
			throw new Error("no experiment open on a whole graph in these records");
		const cases = records
			.query<{ name: string; run: string }, [string, string, number]>(
				`SELECT name, source_run AS run FROM cases WHERE graph_id = ? AND node = ?
				AND name IN (SELECT key FROM json_each((SELECT setup FROM experiments WHERE n = ?), '$.file.read.cases'))`,
			)
			.all(found.graph, found.graph, found.n)
			.slice(0, 12);
		const unused = records
			.query<{ run: string }, [string]>(
				`SELECT name AS run FROM runs WHERE graph_id = ? AND status = 'success' AND started_by = 'seeded'
				ORDER BY started_at DESC`,
			)
			.all(found.graph)
			.filter(({ run }) => !cases.some((each) => each.run === run));
		// another run for each where there are enough: naming the same one again writes less
		const runs = unused.length >= cases.length ? unused : cases;
		const first = cases[0]?.name;
		return {
			refills: [cases[0]?.run, runs[0]?.run ?? cases[1]?.run].map(
				(run) => `${first}=${found.graph}/${run}`,
			),
			exp: String(found.n),
			graph: found.graph,
			fills: cases.map(
				({ name }, at) => `${name}=${found.graph}/${runs[at]?.run}`,
			),
		};
	} finally {
		records.close();
	}
}

/** The project served by the stand-in, at a small model's pace, its settings otherwise its own. */
function standInWritten({ project }: Place, graph: string): void {
	standInSettled(project, graph);
	const config = join(project, "langgraph.json");
	if (!existsSync(config))
		writeFileSync(
			config,
			JSON.stringify({ graphs: { [graph]: "./graph.ts:graph" } }),
		);
	writeFileSync(join(project, SEED_FILE), "[]");
	git(project, "add", ".");
	git(project, "commit", "-qm", "served by the stand-in", "--allow-empty");
}

/** The lines an agent types here, by what each does. */
const linesOf = ({ exp, graph, fills }: Subject) => ({
	reset: ["try", "original", "--reset", "--exp", exp],
	fill: ["case", ...fills, "--exp", exp],
	show: ["show", `exp:${exp}`],
	run: ["run", graph, "--input", QUESTION, "--seed", SEED_FILE],
});

interface StepMeasured {
	name: string;
	waits: Waits;
	/** How long its command took, each time it was typed. */
	tookMs: number[];
	/** Commands that did not end as done, in their words. */
	refusals: string[];
	/** Of the first look alone: how long its answers took. */
	answers?: FirstAnswers;
}

const PAGES: { name: string; watched: Watched }[] = [
	{ name: "no page open", watched: "none" },
	{ name: "page elsewhere", watched: "elsewhere" },
	{ name: "page on the experiment", watched: "experiment" },
];

/** A bench just started: the page's first look with one open, then an agent's work, step by step; what a small request
 * waited in each. */
async function measured(
	bench: Bench,
	subject: Subject,
	watched: Watched,
): Promise<StepMeasured[]> {
	const { exp, fills, refills } = subject;
	const lines = linesOf(subject);
	const waiting = waitsWatched(bench.url);
	const opened = performance.now();
	const page = pageOpened(bench.url, watched, exp);
	const steps: StepMeasured[] = [];
	/** What failed, and first that its bench is gone: the rest follows from it. */
	const orGone = async <Result>(during: string, work: Promise<Result>) => {
		try {
			return await work;
		} catch (error) {
			const why = bench.whyGone();
			throw why
				? new Error(`during ${during}: ${why}`, { cause: error })
				: error;
		}
	};
	const step = async (
		name: string,
		work: (
			typed: (...args: string[]) => Promise<void>,
			refused: (words: string) => void,
		) => Promise<void>,
	) => {
		const tookMs: number[] = [];
		const refusals: string[] = [];
		const typed = async (...args: string[]) => {
			const { exit, text, ms } = await bench.command(...args);
			tookMs.push(ms);
			if (exit !== 0)
				refusals.push(`gbench ${args[0]}: exit ${exit}: ${text.trim()}`);
		};
		const from = performance.now();
		await work(typed, (words) => refusals.push(words));
		await Bun.sleep(PAUSE_MS);
		steps.push({
			name,
			waits: waitsBetween(
				await orGone(name, waiting.soFar()),
				from,
				performance.now(),
			),
			tookMs,
			refusals,
		});
	};
	const run = (typed: (...args: string[]) => Promise<void>) =>
		typed(...lines.run);
	const firstLook = async () => {
		const answers = await page.firstAnswers();
		const over = performance.now();
		steps.push({
			name: "first look, the bench just started",
			waits: waitsBetween(await waiting.soFar(), opened, over),
			tookMs: [],
			refusals: [],
			answers,
		});
	};
	try {
		if (watched !== "none") await orGone("the first look", firstLook());
		await bench.command("attach", `http://localhost:${STAND_IN_PORT}`);
		await orGone("the page's first reads", page.settled());
		await step("try original --reset", (typed) => typed(...lines.reset));
		await step(`case, ${fills.length} names`, (typed) => typed(...lines.fill));
		await step(`show exp:${exp}, in a heavy read`, (typed) =>
			shownInHeavyReads(bench, page, exp, refills, typed),
		);
		await step("run --seed, its server started", run);
		await step("run --seed, server reused", run);
		await step(`try, ${REPLAYED_FOR_MS / 1000} s of replays`, (_, refused) =>
			replayedMeanwhile(bench, exp, refused),
		);
		return steps;
	} finally {
		page.close();
		waiting.stop();
	}
}

/** The experiment replayed for as long as is measured: a `try` over before then left the rest of it at rest. */
async function replayedMeanwhile(
	bench: Bench,
	exp: string,
	refused: (words: string) => void,
): Promise<void> {
	const ended = await Promise.race([
		bench.command(
			...["try", "original", "--exp", exp, "--cases", "all"],
			...["--replays", "3", "--wait", "0"],
		),
		Bun.sleep(REPLAYED_FOR_MS),
	]);
	if (ended)
		refused(
			`gbench try: over before then, exit ${ended.exit}: ${ended.text.trim()}`,
		);
}

/** A command that only reads, typed as the page begins to read what a write moved; at once with no page open. */
async function shownInHeavyReads(
	bench: Bench,
	page: OpenPage,
	exp: string,
	refills: string[],
	typed: (...args: string[]) => Promise<void>,
): Promise<void> {
	for (let shown = 0; shown < SHOWN_TIMES; shown++) {
		const reading = page.nextHeavyRead();
		const refill = refills[shown % refills.length] as string;
		await bench.command("case", refill, "--exp", exp);
		await reading;
		await typed("show", `exp:${exp}`);
	}
}

const inSeconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
const middleOf = (all: readonly number[]) =>
	all.toSorted((one, other) => one - other)[Math.floor(all.length / 2)];

/** What a step's small requests waited over the bar; undefined under it. */
function overTheBar({ ninetyFifth, longest }: Waits): string | undefined {
	const over = [
		...(ninetyFifth >= BAR.ninetyFifth
			? [`95 of 100 ${inSeconds(ninetyFifth)}`]
			: []),
		...(longest > BAR.longest ? [`longest ${inSeconds(longest)}`] : []),
	];
	return over.length ? over.join(", ") : undefined;
}

/** A refusal in one line. */
const inOneLine = (words: string) => words.replace(/\s*\n\s*/g, " · ");

function printed(name: string, steps: readonly StepMeasured[]): void {
	console.log(`\n${name}`);
	console.table(
		Object.fromEntries(
			steps.map(({ name: step, waits, tookMs, answers }) => {
				const command = middleOf(tookMs);
				return [
					step,
					{
						"waited over 60 ms": `${Math.round(waits.share * 100)}%`,
						"95 of 100": inSeconds(waits.ninetyFifth),
						longest: inSeconds(waits.longest),
						"its command": command === undefined ? "" : inSeconds(command),
						...(answers?.state && { "the state": inSeconds(answers.state) }),
						...(answers?.list && { "the list": inSeconds(answers.list) }),
					},
				];
			}),
		),
	);
}

async function main(): Promise<number> {
	const { values } = parseArgs({
		options: {
			ref: { type: "string" },
			against: { type: "string" },
			records: { type: "string" },
			project: { type: "string" },
			exp: { type: "string" },
		},
	});
	standInPortFree();
	const scratch = scratchFolder();
	let standInStopped = () => {};
	try {
		const build = buildOf(values.ref, scratch);
		const other = values.against ? buildOf(values.against, scratch) : undefined;
		const place = values.records
			? givenPlace(values.records, values.project, scratch)
			: // made by the older build: its records are what the newer one opens on a person's machine
				await generatedPlace(other ?? build, scratch, LONG_ONES);
		const subject = subjectIn(place, values.exp);
		const leftOut =
			values.records && !values.project
				? projectMadeUp(place, Number(subject.exp))
				: [];
		standInWritten(place, subject.graph);
		standInStopped = await standInServed(subject.graph);
		const restore = snapshotOf(place, scratch);
		console.log(`${build.name}: a small request every 50 ms`);
		if (leftOut.length)
			console.log(
				`exp:${subject.exp} is replayed without the project's own programs: ${leftOut.join(", ")}`,
			);
		const wrong = new Set<string>();
		for (const { name, watched } of PAGES) {
			restore();
			const bench = await benchStarted(build, place);
			try {
				const atRest = bench.memory();
				const steps = await measured(bench, subject, watched);
				printed(name, steps);
				console.log(
					`the bench's memory: ${atRest} MB just started, ${bench.memory()} MB after`,
				);
				for (const { name: step, refusals, waits } of steps) {
					for (const words of refusals)
						wrong.add(`not done: ${step}: ${inOneLine(words)}`);
					const over = watched === "none" ? undefined : overTheBar(waits);
					if (over) wrong.add(`over the bar: ${name}, ${step}: ${over}`);
				}
			} finally {
				await bench.stop();
			}
		}
		if (other) {
			const { reset, fill, show, run } = linesOf(subject);
			const lines: Line[] = [
				{ name: "try original --reset", args: reset },
				{ name: "case", args: fill },
				{ name: "show", args: show },
				{ name: "run --seed, its server started", args: run },
				{ name: "run --seed, server reused", args: run },
			];
			const { rows, refusals, slower } = await commandsCompared(
				[build, other],
				{ place, restore, lines },
			);
			console.log(`\nits commands, no page open, against ${other.name}`);
			console.table(rows);
			for (const words of refusals) wrong.add(`not done: ${inOneLine(words)}`);
			for (const words of slower) wrong.add(`slower: ${words}`);
		}
		for (const words of wrong) console.log(words);
		return wrong.size ? 1 : 0;
	} finally {
		standInStopped();
		removeScratch(scratch);
	}
}

process.exit(await main());
