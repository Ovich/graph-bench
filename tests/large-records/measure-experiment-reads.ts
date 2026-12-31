// W-2: the page's experiment reads at the client's scale, in process: an experiment of many cases, versions and replays
// beside thousands of Activity rows, built in a temp home through the records' own writer; prints each read's time (ms)
// and size. No instance, no server, no key.
// bun tests/large-records/measure-experiment-reads.ts [--cases 30] [--versions 5] [--replays 4] [--activity 5000]
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { versionReplaysResponse } from "../../apps/gbench/src/instance/reading/experiment-detail";
import {
	experimentShownResponse,
	experimentsListedResponse,
} from "../../apps/gbench/src/instance/experiments-route";
import {
	activityResponse,
	stateOf,
} from "../../apps/gbench/src/instance/read-api";
import { Records } from "../../apps/gbench/src/records";

const { values } = parseArgs({
	options: {
		cases: { type: "string", default: "30" },
		versions: { type: "string", default: "5" },
		replays: { type: "string", default: "4" },
		activity: { type: "string", default: "5000" },
	},
});
const CASES = Number(values.cases);
const VERSIONS = Number(values.versions);
const REPLAYS = Number(values.replays);
const ACTIVITY_ROWS = Number(values.activity);
/** A replay's answer as a graph step leaves it: a few kB of text. */
const ANSWER_SIZE = 6_000;
const POLLS_MEASURED = 3;

const home = mkdtempSync(join(tmpdir(), "gbench-w2-"));
const folder = join(home, "project");
mkdirSync(folder, { recursive: true });
const records = Records.open(folder, { home, clock: () => new Date() });
const at = new Date().toISOString();

function writeExperiment() {
	const caseNames = Array.from({ length: CASES }, (_, k) => `c${k + 1}`);
	for (const [k, name] of caseNames.entries())
		records.cases.fill({
			name,
			graph: "agent_js",
			node: "callModel",
			namespace: "",
			sourceRun: `run-${name}`,
			taskId: `t-${name}`,
			step: k + 1,
			input: { messages: [{ type: "human", content: `case ${name}` }] },
			asNode: "__start__",
			configurable: {},
			startedAt: at,
			calls: 1,
		} as never);
	const versionNames = [
		"original",
		...Array.from({ length: VERSIONS - 1 }, (_, k) => `v${k + 1}`),
	];
	for (const name of versionNames)
		records.versions.put({
			name,
			ref: "HEAD",
			commit: `c0ffee${name}`,
			worktree: folder,
			original: name === "original",
		} as never);
	const asked = [
		{
			name: "clear",
			asks: "Which is plainer?",
			grader: "pairwise",
			nodes: ["callModel"],
		},
	];
	const read = {
		see: "plainer",
		workOn: { graph: "agent_js", step: "callModel" },
		cases: Object.fromEntries(caseNames.map((name) => [name, {}])),
		better: asked,
		mustNotWorsen: [],
		safeToReplay: ["callModel"],
		disputed: [],
		by: { see: "person", clear: "agent" },
	};
	records.experiments.add(read.see, {
		file: { path: "experiment.yaml", read },
		versions: versionNames,
		asked: Object.fromEntries(
			versionNames
				.slice(1)
				.map((name) => [
					name,
					{ waves: [{ at, cases: caseNames, replays: REPLAYS }] },
				]),
		),
		original: "c0ffeeoriginal",
		rubric: { criteria: asked, at },
	} as never);
	const answer = "word ".repeat(ANSWER_SIZE / 5);
	for (const caseName of caseNames)
		for (const version of versionNames)
			for (let k = 1; k <= REPLAYS; k++) {
				const id = `exp:1/${caseName}/${version}/${k}`;
				records.samples.add({
					id,
					caseName,
					version,
					commit: `c0ffee${version}`,
					nodes: [
						{
							node: "callModel",
							output: {
								messages: [{ type: "ai", content: `${answer}${k}` }],
							},
							at: 0,
							ms: 300,
						},
					],
					sources: {
						messages: [{ type: "human", content: `case ${caseName}` }],
					},
					calls: [
						{
							node: "callModel",
							step: "callModel",
							model: "claude-haiku-5-5",
							usage: { input: 40, output: 8 },
							cost: 0.00001,
							cache: { read: 0, write: 0 },
						},
					],
					cost: 0.00001,
					cache: { read: 0, write: 0 },
					ms: 300,
				} as never);
				records.experiments.hold(1, { caseName, version, k, sampleId: id });
			}
	for (let row = 0; row < ACTIVITY_ROWS; row++)
		records.activity.add({
			kind: row % 10 === 0 ? "verb" : "event",
			act: row % 10 === 0,
			graphId: "agent_js",
			text: `replayed case c${row % CASES} for v${row % VERSIONS}: ${"x".repeat(160)}`,
		} as never);
}

async function reportRead(what: string, read: () => unknown) {
	const times: number[] = [];
	let size = 0;
	for (let poll = 0; poll < POLLS_MEASURED; poll++) {
		const started = performance.now();
		const answered = read();
		const text =
			answered instanceof Response
				? await answered.text()
				: JSON.stringify(answered);
		times.push(performance.now() - started);
		size = text.length;
	}
	console.log(
		`${what}: ${times.map((ms) => Math.round(ms)).join(", ")} ms; ${Math.round(size / 1000)} kB`,
	);
}

try {
	writeExperiment();
	console.log(
		`exp:1 ${CASES} cases × ${VERSIONS} versions × ${REPLAYS} replays; ${ACTIVITY_ROWS} Activity rows`,
	);
	await reportRead("GET /api/experiments", () =>
		experimentsListedResponse(records),
	);
	await reportRead("GET /api/experiments/1", () =>
		experimentShownResponse(records, "1"),
	);
	await reportRead("GET /api/experiments/1/versions/v1", () =>
		versionReplaysResponse(records, "1", "v1"),
	);
	await reportRead("GET /api/activity?since=0", () =>
		activityResponse(
			{ records } as never,
			new URL("http://127.0.0.1/api/activity?since=0"),
		),
	);
	await reportRead("GET /api/state", () =>
		stateOf({
			records,
			discovery: { assistantOf: () => undefined },
			instance: { port: 0, startedAt: "", version: "" },
		} as never),
	);
} finally {
	records.close();
	rmSync(home, { recursive: true, force: true });
}
