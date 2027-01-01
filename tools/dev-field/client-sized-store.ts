// A records store the size and shape of the first client's (P-2), built from what a copy of its records counted on
// 2026-12-23, its shape and counts only, none of its content: about 900 runs over 15 graphs (two in five the bench's, over
// half an app's, each nested in another run), 4k stream calls, 7k captured calls (an 11 kB request each), 1.3k entries,
// 5k Activity rows, 23 recordings, a spending cap; 4 experiments holding 800 samples (5k sample calls), 27 comparisons
// (31 MB of setups, the largest 3.4 MB), 7.7k judgements and 3 calibration draws of 4 MB. Built in a temp folder through
// the records' own writer. Never shipped: the slow answer-times test reads it.
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setDailyBudget } from "../../apps/gbench/src/cost/daily-budget";
import {
	type ComparisonSetup,
	Records,
	type SampleCallRecord,
} from "../../apps/gbench/src/records";
import { setupOf } from "../../apps/gbench/src/records/recorded-fixture";

/** The client's graphs and how many runs each holds, its first the app's outer graph, its second nested in it. */
const RUNS_BY_GRAPH: readonly [string, number][] = [
	["application", 191],
	["profile_reading", 140],
	["offer", 157],
	["settle_rows", 208],
	["intake", 47],
	["cv_phase", 40],
	["fact_gathering_script", 23],
	["settle", 20],
	["cv_rows", 18],
	["profile_reading_documents", 13],
	["strategy", 12],
	["section_review", 3],
	["cv-editor", 2],
	["draft_phase", 1],
	["soft_skills_read", 1],
];
/** One run in this many is the bench's own; of the rest, most an app's, nested in an outer run. */
const BENCH_RUN_EVERY = 5;
const RUN_VALUES_SIZE = 12_000;
const RUN_INPUT_SIZE = 8_000;
/** Stream model calls per run, as many as the client's 3.9k over its runs. */
const CALLS_PER_RUN = 4;
/** Captured calls per stream call: retries and the hook's own besides, 7.4k over 3.9k. */
const CAPTURED_PER_CALL = 2;
const CAPTURED_REQUEST_SIZE = 11_000;
const ENTRY_INPUT_SIZE = 24_000;
const ACTIVITY_ROWS = 5_042;
const RECORDINGS = 23;

const EXPERIMENTS = 4;
const CASES_PER_EXPERIMENT = 25;
const VERSIONS = ["original", "v1", "v2", "v3"];
const REPLAYS_PER_CASE = 2;
const SAMPLE_NODES_SIZE = 26_000;
const SAMPLE_CALLS = 6;
const SAMPLE_CALL_REQUEST_SIZE = 9_000;
/** Comparisons per experiment: 27 over 4. */
const COMPARISONS_PER_EXPERIMENT = 7;
/** A sample's text as its judges read it: most setups about 1 MB, the largest a few. */
const READ_TEXT_SIZE = 9_000;
const CALIBRATION_DRAWS = 3;
const CALIBRATION_OUTPUT_SIZE = 20_000;

const MODEL = "claude-sonnet-5-5";
const START = Date.parse("2026-11-01T00:00:00Z");
const clock = () => new Date(START + 60 * 86_400_000);
const isoAt = (minutes: number) =>
	new Date(START + minutes * 60_000).toISOString();

/** Text that differs per seed, so no two blobs are the same bytes. */
function textOf(seed: number, size: number): string {
	const word = `w${seed.toString(36)}`;
	return `${word} `.repeat(Math.ceil(size / (word.length + 1))).slice(0, size);
}

const encoder = new TextEncoder();
const CRITERIA: ComparisonSetup["criteria"] = [
	{
		name: "correct",
		asks: "Is it correct?",
		grader: "pairwise",
		nodes: ["read"],
	},
	{ name: "clear", asks: "Is it clear?", grader: "pairwise", nodes: ["read"] },
];

interface ClientSizedStore {
	home: string;
	folder: string;
	records: Records;
	/** A run the page opens, of the graph the picker was slow on. */
	opened: { graphId: string; name: string };
}

function buildClientSizedStore(): ClientSizedStore {
	const home = mkdtempSync(join(tmpdir(), "gbench-client-sized-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	setDailyBudget(records, 500, "ok", isoAt(0));
	for (const [graphId] of RUNS_BY_GRAPH)
		records.graphs.upsert({
			graphId,
			url: "http://127.0.0.1:2170",
			language: "js",
			state: "gone",
		});
	let index = 0;
	let outerEntry: string | undefined;
	for (const [graphId, runs] of RUNS_BY_GRAPH)
		for (let at = 0; at < runs; at++, index++) {
			if (at % Math.ceil(runs / RECORDINGS) === 0) {
				records.recordings.stop();
				records.recordings.start();
			}
			outerEntry = addRun(records, graphId, at, index, outerEntry);
		}
	records.recordings.stop();
	for (let row = 0; row < ACTIVITY_ROWS; row++)
		records.activity.add({
			kind: row % 3 ? "event" : "verb",
			act: row % 3 === 0,
			graphId: RUNS_BY_GRAPH[row % RUNS_BY_GRAPH.length]?.[0],
			text: textOf(row, 60),
		});
	for (let n = 0; n < EXPERIMENTS; n++) addExperiment(records, n);
	return {
		home,
		folder,
		records,
		opened: { graphId: "profile_reading", name: "r140" },
	};
}

/** One run, its calls and captured calls, and its entry: the app's nested in the last outer one. Returns the outer entry. */
function addRun(
	records: Records,
	graphId: string,
	at: number,
	index: number,
	outerEntry: string | undefined,
): string | undefined {
	const name = `r${at + 1}`;
	const run = { graphId, name };
	const runId = `run-${index}`;
	const isBench = index % BENCH_RUN_EVERY === 0;
	const startedAt = isoAt(index * 10);
	records.runs.create({
		...run,
		threadId: `thread-${index}`,
		runId,
		startedBy: isBench ? "graph-bench" : "app",
		byBench: isBench,
		worktree: "",
		commit: "",
		status: "success",
		startedAt,
		endedAt: isoAt(index * 10 + 5),
		input: { text: textOf(index, RUN_INPUT_SIZE) },
		values: { text: textOf(index + 1, RUN_VALUES_SIZE) },
	});
	for (let n = 1; n <= CALLS_PER_RUN; n++) {
		const seed = index * 100 + n;
		records.calls.add(run, {
			kind: "model",
			n,
			lcRunId: `lc-${seed}`,
			node: "read",
			path: ["read"],
			step: n,
			model: MODEL,
			provider: "anthropic",
			params: { model: MODEL },
			context: [
				{ role: "user", parts: [{ type: "text", text: textOf(seed, 300) }] },
			],
			response: {
				role: "assistant",
				parts: [{ type: "text", text: textOf(seed, 1_000) }],
				stopReason: "end_turn",
				streamed: true,
			},
			usage: { input_tokens: 3_000, output_tokens: 300 },
			sentMs: n * 2_000,
			firstContentMs: n * 2_000 + 400,
			endedMs: n * 2_000 + 1_500,
			state: "ended",
			source: "live",
		});
		for (let copy = 0; copy < CAPTURED_PER_CALL; copy++)
			records.captured.add({
				id: `c-${seed}-${copy}`,
				runId,
				node: "read",
				checkpointNs: "read:x",
				step: n,
				host: "api.anthropic.com",
				path: "/v1/messages",
				status: 200,
				requestHeaders: { "content-type": "application/json" },
				requestBody: encoder.encode(
					JSON.stringify({
						model: MODEL,
						messages: [
							{
								role: "user",
								content: textOf(seed + copy, CAPTURED_REQUEST_SIZE),
							},
						],
					}),
				),
				responseHeaders: { "content-type": "application/json" },
				responseBody: encoder.encode(
					JSON.stringify({
						id: `msg-${seed}-${copy}`,
						role: "assistant",
						content: [{ type: "text", text: textOf(seed, 400) }],
						usage: { input_tokens: 3_000, output_tokens: 300 },
					}),
				),
				startedAt,
				doneAt: startedAt,
				retry: copy,
				pid: 1,
			});
	}
	// the app's outer graph starts an outer entry; the others' app runs are nested in the newest one
	const isOuter = graphId === "application";
	if (isBench || (!isOuter && outerEntry === undefined)) return outerEntry;
	const entry = `entry-${index}`;
	records.entries.add({
		type: "invoke",
		t: Date.parse(startedAt),
		pid: 1,
		entry,
		root_run_id: isOuter ? entry : (outerEntry ?? entry),
		...(isOuter ? {} : { parentEntry: outerEntry }),
		graph: graphId,
		input: { text: textOf(index + 2, ENTRY_INPUT_SIZE) },
		configurable: {},
	});
	return isOuter ? entry : outerEntry;
}

function sampleCallsOf(seed: number): SampleCallRecord[] {
	return Array.from({ length: SAMPLE_CALLS }, (_, n) => ({
		node: "read",
		step: "read",
		model: MODEL,
		usage: { input_tokens: 3_000, output_tokens: 300 },
		cost: 0.01,
		cache: { read: 0, write: 0 },
		request: { text: textOf(seed * 10 + n, SAMPLE_CALL_REQUEST_SIZE) },
		response: { text: textOf(seed, 500) },
	}));
}

/** An experiment: its cases replayed on each version, compared and judged, a calibration drawn on its newest comparison. */
function addExperiment(records: Records, at: number) {
	const cases = Array.from(
		{ length: CASES_PER_EXPERIMENT },
		(_, n) => `case-${at}-${n}`,
	);
	const { n } = records.experiments.add(`question ${at}`, {
		...setupOf(CRITERIA),
		versions: VERSIONS,
		asked: Object.fromEntries(
			VERSIONS.slice(1).map((name) => [
				name,
				{ waves: [{ at: "", cases, replays: REPLAYS_PER_CASE }] },
			]),
		),
	});
	const sampleOf = (caseName: string, version: string, k: number) =>
		`exp:${n}/${caseName}/${version}/${k}`;
	for (const [c, caseName] of cases.entries())
		for (const version of VERSIONS)
			for (let k = 0; k < REPLAYS_PER_CASE; k++) {
				const id = sampleOf(caseName, version, k);
				const seed = n * 10_000 + c * 100 + k;
				records.samples.add({
					id,
					caseName,
					version,
					commit: "abc1234",
					nodes: [{ node: "read", output: textOf(seed, SAMPLE_NODES_SIZE) }],
					sources: {},
					calls: sampleCallsOf(seed),
					cost: 0.06,
					cache: { read: 0, write: 0 },
					ms: 1_000,
				} as Parameters<Records["samples"]["add"]>[0]);
				records.experiments.hold(n, { caseName, version, k, sampleId: id });
			}
	for (let made = 0; made < COMPARISONS_PER_EXPERIMENT; made++) {
		const b = VERSIONS[1 + (made % (VERSIONS.length - 1))] ?? "v1";
		const pairs = cases.flatMap((caseName, c) =>
			Array.from({ length: REPLAYS_PER_CASE }, (_, k) => ({
				id: `p${c}-${k}`,
				case: caseName,
				a: sampleOf(caseName, "original", k),
				b: sampleOf(caseName, b, k),
			})),
		);
		const comparison = records.comparisons.add(
			n,
			(number): ComparisonSetup => ({
				experiment: n,
				a: "original",
				b,
				selfCheck: false,
				rubric: 1,
				confidence: 0.9,
				threads: Object.fromEntries(cases.map((each) => [each, each])),
				tried: made,
				criteria: CRITERIA,
				folder: `compare-${number}`,
				pairs,
				files: CRITERIA.map((criterion) => ({
					grader: "pairwise" as const,
					path: `compare-${number}/${criterion.name}.md`,
					answers: `compare-${number}/${criterion.name}.answers.jsonl`,
					reading: criterion.name,
					items: pairs.map((pair) => ({
						id: pair.id,
						pair: pair.id,
						first: "a" as const,
					})),
				})),
				leftOut: [],
				checksFailed: [],
				// the newest of each experiment is several times the others, as the client's largest
				readTexts: pairs.flatMap((pair, p) =>
					[pair.a, pair.b].map((sample) => ({
						sample,
						readings: ["correct", "clear"],
						text: textOf(
							number * 1_000 + p,
							made === COMPARISONS_PER_EXPERIMENT - 1
								? READ_TEXT_SIZE * 3
								: READ_TEXT_SIZE,
						),
					})),
				),
			}),
		);
		records.comparisons.judged(
			comparison.n,
			pairs.flatMap((pair, p) =>
				CRITERIA.map((criterion) => ({
					from: `${criterion.name}.answers.jsonl`,
					item: pair.id,
					reading: criterion.name,
					value: p % 3 ? 1 : 0,
					why: textOf(p, 150),
				})),
			),
		);
		if (made === COMPARISONS_PER_EXPERIMENT - 1 && at < CALIBRATION_DRAWS)
			records.calibrations.add(n, {
				criteria: CRITERIA.map((each) => each.name),
				words: {},
				pairs: pairs.map((pair, p) => ({
					id: pair.id,
					comparison: comparison.n,
					pair: pair.id,
					case: pair.case,
					samples: { a: pair.a, b: pair.b },
					first: "a",
					half: "random",
					outputs: {
						correct: [
							textOf(p, CALIBRATION_OUTPUT_SIZE),
							textOf(p + 1, CALIBRATION_OUTPUT_SIZE),
						],
					},
					grader: {},
					labels: {},
				})),
			});
	}
	records.experiments.state(n, "ended");
}

/** Run as a script it prints `{ home, folder, opened }` of the store it built, for a caller that reads it (the slow answer-times test). */
if (import.meta.main) {
	const { home, folder, records, opened } = buildClientSizedStore();
	records.close();
	console.log(JSON.stringify({ home, folder, opened }));
}
