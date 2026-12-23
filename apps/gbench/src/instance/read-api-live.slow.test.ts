// G-2: the page's routes while a recording writes, on a store the first client's shape (tools/dev-field/client-sized-store.ts):
// the instance's intake running as it does for a served project, the app's hook appending an open root's nested invokes,
// store calls and model calls before every read. Skipped unless GBENCH_SLOW=1.
import { expect, test } from "bun:test";
import { appendFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Calls } from "../calls";
import { Recording } from "../recording";
import { Records } from "../records";
import { Runs } from "../runs";
import { experimentsOverviewResponse } from "./experiments-route";
import {
	cacheResponse,
	callsResponse,
	costResponse,
	recordingsResponse,
	runsResponse,
	stateOf,
} from "./read-api";

const CLIENT_FIXTURE_SCRIPT = join(
	import.meta.dir,
	"..",
	"..",
	"..",
	"..",
	"tools",
	"dev-field",
	"client-sized-store.ts",
);
const BUILD_AND_MEASURE_LIMIT_MS = 180_000;
const ROUNDS = 15;
/** Nested invokes the app makes between two reads, each with its store calls and two model calls. */
const NESTED_PER_READ = 2;
const STORE_CALLS_PER_INVOKE = 3;
const REQUEST_SIZE = 11_000;

/** Each route's median while recording: 3× what it took on 2026-12-23 or 100 ms, far under the 1 s a live view must keep. */
const LIVE_BOUNDS_MS: Record<string, number> = {
	state: 100,
	experiments: 100,
	"graph runs": 100,
	picker: 100,
	"run calls": 100,
	"run cache": 100,
	"run cost": 100,
};
/** The intake's read of what the hook wrote since the last, one tick. */
const INTAKE_TICK_MOST_MS = 150;

const median = (values: number[]): number =>
	[...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** The app's hook, appending to its capture file as a recording does: an open root, nested invokes under it. */
function appHookWriting(file: string) {
	const pid = process.pid;
	const b64 = (text: string) => Buffer.from(text).toString("base64");
	const line = (fields: object) =>
		appendFileSync(
			file,
			`${JSON.stringify({ t: Date.now(), pid, ...fields })}\n`,
		);
	const root = `live-root-${Date.now()}`;
	let calls = 0;
	let invokes = 0;
	let seq = 0;
	line({
		type: "invoke",
		entry: root,
		root_run_id: root,
		graph: "application",
		input: { text: "z".repeat(REQUEST_SIZE) },
		configurable: {},
		endSaid: true,
	});
	const modelCall = (entry: string) => {
		calls++;
		const id = `${pid}-${calls}`;
		line({
			type: "start",
			id,
			layer: "fetch",
			method: "POST",
			host: "api.anthropic.com",
			path: "/v1/messages",
			request_headers: { "content-type": "application/json" },
			retry: 0,
			node: "read",
			step: 1,
			checkpoint_ns: "read:x",
			root_run_id: root,
			graph_id: "profile_reading",
			entry,
		});
		line({
			type: "request_body",
			id,
			b64: b64(
				JSON.stringify({
					model: "claude-sonnet-5-5",
					messages: [{ role: "user", content: "x".repeat(REQUEST_SIZE) }],
				}),
			),
		});
		line({
			type: "response",
			id,
			status: 200,
			response_headers: { "content-type": "application/json" },
		});
		line({
			type: "chunk",
			id,
			b64: b64(
				JSON.stringify({
					id: `msg_${id}`,
					role: "assistant",
					content: [{ type: "text", text: "y".repeat(800) }],
					usage: { input_tokens: 3_000, output_tokens: 200 },
				}),
			),
		});
		line({ type: "done", id });
	};
	return {
		nested: () => {
			invokes++;
			const entry = `${root}-${invokes}`;
			line({
				type: "invoke",
				entry,
				root_run_id: root,
				parentEntry: root,
				seq,
				graph: "profile_reading",
				input: { text: "z".repeat(REQUEST_SIZE) },
				configurable: {},
			});
			for (let at = 0; at < STORE_CALLS_PER_INVOKE; at++) {
				seq++;
				line({
					type: "store",
					entry,
					node: "read",
					step: 1,
					seq,
					op: "put",
					namespace: ["profiles", `p${invokes}`],
					key: `k${at}`,
					value: { text: "w".repeat(2_000) },
				});
			}
			modelCall(entry);
			modelCall(entry);
		},
	};
}

test.skipIf(process.env.GBENCH_SLOW !== "1")(
	"G-2: while a recording writes, every page route answers within its bound on a store the first client's shape",
	async () => {
		const built = Bun.spawnSync(["bun", CLIENT_FIXTURE_SCRIPT], {
			windowsHide: true,
		});
		if (built.exitCode !== 0) throw new Error(built.stderr.toString());
		const { home, folder, opened } = JSON.parse(built.stdout.toString()) as {
			home: string;
			folder: string;
			opened: { graphId: string; name: string };
		};
		const records = Records.open(folder, { home, clock: () => new Date() });
		const capture = records.project.captureFolder;
		mkdirSync(capture, { recursive: true });
		// as the instance's intakeOf has it for a served project
		const intake = Calls.captured.startIntake(records, {
			folder: capture,
			clock: () => new Date(),
			isGone: () => false,
			keptCall: (call) => Runs.keepAppRun(records, folder, call, false),
			keptEntry: (line, _file, seeded) =>
				Runs.keepEntry(records, folder, line, seeded),
			keptOutput: (line) => Runs.keepEntryOutput(records, line),
			touchedRoots: (roots, ended) =>
				Recording.tagEntries(records, roots, ended),
			rootsClosed: (closings) => Runs.closeEntryRuns(records, closings),
		});
		try {
			const hook = appHookWriting(
				join(
					capture,
					`${process.pid}.${new Date().toISOString().slice(0, 10)}.jsonl`,
				),
			);
			const runParams = { graphId: opened.graphId, run: opened.name };
			const [newestRecording] = (await recordingsResponse(records).json()) as {
				id: number;
			}[];
			const routes: Record<string, () => Response | unknown> = {
				state: () =>
					stateOf({
						records,
						discovery: { assistantOf: () => undefined },
						instance: { port: 0, startedAt: "", version: "" },
					}),
				experiments: () => experimentsOverviewResponse(records),
				"graph runs": () =>
					runsResponse(
						records,
						new URL(`http://bench/api/runs?graph=${opened.graphId}`),
					),
				picker: () =>
					runsResponse(
						records,
						new URL(`http://bench/api/runs?recording=${newestRecording?.id}`),
					),
				"run calls": () => callsResponse(records, runParams),
				"run cache": () =>
					cacheResponse(records, runParams, new URL("http://bench/")),
				"run cost": () => costResponse(records, runParams),
			};
			const timed = async (read: () => Response | unknown) => {
				const started = performance.now();
				const answer = read();
				if (answer instanceof Response) {
					expect(answer.ok).toBe(true);
					await answer.text();
				}
				return performance.now() - started;
			};
			for (const read of Object.values(routes)) await timed(read);
			const took: Record<string, number[]> = {};
			const ticks: number[] = [];
			for (let round = 0; round < ROUNDS; round++)
				for (const [route, read] of Object.entries(routes)) {
					for (let at = 0; at < NESTED_PER_READ; at++) hook.nested();
					const started = performance.now();
					intake.tick();
					ticks.push(performance.now() - started);
					took[route] = [...(took[route] ?? []), await timed(read)];
				}
			const over = Object.entries(took).flatMap(([route, times]) => {
				console.log(
					`${route} while recording: median ${Math.round(median(times))} ms`,
				);
				return median(times) > (LIVE_BOUNDS_MS[route] ?? 0)
					? [`${route} ${Math.round(median(times))} ms`]
					: [];
			});
			console.log(`intake tick: median ${Math.round(median(ticks))} ms`);
			expect(over).toEqual([]);
			expect(median(ticks)).toBeLessThan(INTAKE_TICK_MOST_MS);
			// the recording was taken in: its nested runs are there, the app's
			expect(
				records.runs.heads({ graphId: "profile_reading", limit: 1 })[0]
					?.startedBy,
			).toBe("app");
		} finally {
			intake.stop();
			records.close();
			rmSync(home, { recursive: true, force: true });
		}
	},
	BUILD_AND_MEASURE_LIMIT_MS,
);
