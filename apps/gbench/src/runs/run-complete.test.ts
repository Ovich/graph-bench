// #fix-run-complete: a run reads ended only once it is whole in the records. A stream that closed before its last
// parts (the last node's task, the final `values`) is filled from the thread's history BEFORE the status turns, so a
// wait that returns on "success" and the `show` after it hold every node and the final values; while the bench still
// records a run, `show` says so.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { FollowedRuns } from "./followed-runs";
import { showVerb } from "./index";

function recordsAt(prefix: string) {
	const home = mkdtempSync(join(tmpdir(), prefix));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, {
		home,
		clock: () => new Date("2026-12-11T10:00:00Z"),
	});
	return { folder, records };
}

const run = {
	graphId: "editor",
	name: "r1",
	threadId: "thread-1",
	runId: "run-1",
	byBench: true,
};

/** The thread as the server holds it once the run ended: planned, then the writer, then the join. */
const history = [
	{
		values: { written: ["headline"], outcome: { edits: 2 } },
		next: [],
		tasks: [],
		checkpoint: {
			thread_id: "thread-1",
			checkpoint_ns: "",
			checkpoint_id: "c3",
		},
		parent_checkpoint: { checkpoint_id: "c2" },
		metadata: { run_id: "run-1", step: 3, source: "loop" },
		created_at: "2026-12-11T10:00:03Z",
	},
	{
		values: { written: ["headline"] },
		next: ["edits_joined"],
		tasks: [
			{
				id: "t-join",
				name: "edits_joined",
				interrupts: [],
				result: { outcome: { edits: 2 } },
			},
		],
		checkpoint: {
			thread_id: "thread-1",
			checkpoint_ns: "",
			checkpoint_id: "c2",
		},
		parent_checkpoint: { checkpoint_id: "c1" },
		metadata: { run_id: "run-1", step: 2, source: "loop" },
		created_at: "2026-12-11T10:00:02Z",
	},
	{
		values: {},
		next: ["section_written"],
		tasks: [
			{
				id: "t-write",
				name: "section_written",
				interrupts: [],
				result: { written: ["headline"] },
			},
		],
		checkpoint: {
			thread_id: "thread-1",
			checkpoint_ns: "",
			checkpoint_id: "c1",
		},
		parent_checkpoint: { checkpoint_id: "c0" },
		metadata: { run_id: "run-1", step: 1, source: "loop" },
		created_at: "2026-12-11T10:00:01Z",
	},
	{
		values: {},
		next: ["planned"],
		tasks: [{ id: "t-plan", name: "planned", interrupts: [], result: {} }],
		checkpoint: {
			thread_id: "thread-1",
			checkpoint_ns: "",
			checkpoint_id: "c0",
		},
		parent_checkpoint: null,
		metadata: { run_id: "run-1", step: 0, source: "loop" },
		created_at: "2026-12-11T10:00:00Z",
	},
	// the input checkpoint: its `__start__` task is the graph's entry, never one of the run's nodes (#fix-nodes-start)
	{
		values: {},
		next: ["__start__"],
		tasks: [
			{
				id: "t-start",
				name: "__start__",
				interrupts: [],
				result: { draft: {} },
			},
		],
		checkpoint: {
			thread_id: "thread-1",
			checkpoint_ns: "",
			checkpoint_id: "c-1",
		},
		parent_checkpoint: null,
		metadata: { run_id: "run-1", step: -1, source: "input" },
		created_at: "2026-12-11T10:00:00Z",
	},
];

test("a run whose stream closed early reads ended only once its last node and final values are recorded", async () => {
	const { records } = recordsAt("gbench-run-complete-");
	records.runs.create({
		...run,
		startedBy: "graph-bench",
		worktree: "",
		commit: "",
	});
	// what the stream gave before it closed: the first two nodes, the values before the join
	records.runs.update(run, { values: { written: ["headline"] } } as never);
	records.tasks.add(run, {
		namespace: "",
		node: "planned",
		taskId: "t-plan",
		step: 1,
		startedAt: "2026-12-11T10:00:00Z",
	});
	records.tasks.add(run, {
		namespace: "",
		node: "section_written",
		taskId: "t-write",
		step: 2,
		startedAt: "2026-12-11T10:00:01Z",
	});
	let statusWhenHistoryRead: string | undefined;
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: (request) => {
			const path = new URL(request.url).pathname;
			if (path.endsWith("/history")) {
				statusWhenHistoryRead = records.runs.get(run)?.status;
				return Response.json(history);
			}
			if (path.endsWith("/state")) return Response.json(history[0]);
			if (path.includes("/runs/"))
				return Response.json({
					run_id: "run-1",
					status: "success",
					created_at: "2026-12-11T10:00:00Z",
					updated_at: "2026-12-11T10:00:03Z",
				});
			return Response.json({
				thread_id: "thread-1",
				status: "idle",
				values: history[0]?.values,
				interrupts: {},
			});
		},
	});
	const followed = new FollowedRuns(
		records,
		() => new Date("2026-12-11T10:00:04Z"),
	);
	const ended = await followed.end(
		{ url: `http://127.0.0.1:${server.port}`, headers: {} },
		run,
	);
	server.stop(true);
	expect(ended).toBe(true);
	// the history was read while the run still read running: a wait could not return "success" before it
	expect(statusWhenHistoryRead).not.toBe("success");
	const row = records.runs.get(run);
	expect(row?.status).toBe("success");
	expect(row?.values).toEqual({ written: ["headline"], outcome: { edits: 2 } });
	expect(records.tasks.list(run).map((task) => task.node)).toEqual([
		"planned",
		"section_written",
		"edits_joined",
	]);
	// the history times no task: each ended with its step's checkpoint
	expect(records.tasks.list(run).map((task) => task.endedAt)).toEqual([
		"2026-12-11T10:00:01Z",
		"2026-12-11T10:00:02Z",
		"2026-12-11T10:00:03Z",
	]);
	records.close();
});

test("show says a run is still being recorded, never presenting it as whole", async () => {
	const { folder, records } = recordsAt("gbench-run-recording-");
	records.runs.create({
		...run,
		startedBy: "graph-bench",
		worktree: "",
		commit: "",
	});
	records.runs.update(run, {
		status: "running",
		values: { written: [] },
	} as never);
	records.tasks.add(run, {
		namespace: "",
		node: "planned",
		taskId: "t-plan",
		step: 1,
		startedAt: "t",
	});
	const context = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
	};
	const answer = await showVerb(context, {
		verb: "show",
		args: [`${run.graphId}/${run.name}`],
		flags: {},
		folder,
	});
	expect(answer.text).toContain("still recording, 1 step so far");
	records.runs.update(run, { status: "success" } as never);
	const ended = await showVerb(context, {
		verb: "show",
		args: [`${run.graphId}/${run.name}`],
		flags: {},
		folder,
	});
	expect(ended.text).not.toContain("still recording");
	records.close();
});

test("show lists a node run's nodes that ran and names the pending one as its next (run-node#1247)", async () => {
	const { folder, records } = recordsAt("gbench-node-run-show-");
	const nodeRun = {
		...run,
		name: "sw-accept",
		startedAtNode: "section_written",
	};
	records.runs.create({
		...nodeRun,
		startedBy: "graph-bench",
		worktree: "",
		commit: "",
	});
	records.runs.update(nodeRun, { status: "success" } as never);
	records.tasks.add(nodeRun, {
		namespace: "",
		node: "section_written",
		taskId: "t-write",
		step: 1,
		startedAt: "2026-12-11T10:00:00Z",
	});
	records.tasks.end(nodeRun, "t-write", { endedAt: "2026-12-11T10:00:01Z" });
	// the task interrupt_after left pending: scheduled, never run
	records.tasks.add(nodeRun, {
		namespace: "",
		node: "edits_joined",
		taskId: "t-join",
		step: 2,
		startedAt: "t",
	});
	const answer = await showVerb(
		{ folder, clock: () => new Date(), authHeader: undefined, records },
		{ verb: "show", args: [`${run.graphId}/sw-accept`], flags: {}, folder },
	);
	expect(answer.text).toContain("steps: section_written");
	expect(answer.text).not.toContain("section_written -> edits_joined");
	expect(answer.text).toContain(
		"stopped after section_written; next: edits_joined",
	);
	records.close();
});

test.each([
	[
		"the JS server's, JSON in a string",
		'{"message":"400 refused","name":"BadRequestError"}',
		"BadRequestError: 400 refused",
	],
	[
		"the Python server's, its exception written out",
		"BadRequestError('400 refused')",
		"BadRequestError('400 refused')",
	],
])(
	"a failed run whose stream said nothing keeps the error its thread holds on the task: %s",
	async (_, given, kept) => {
		const { records } = recordsAt("gbench-run-error-");
		records.runs.create({
			...run,
			byBench: false,
			startedBy: "another client",
			worktree: "",
			commit: "",
		});
		const [, joined] = history;
		const failed = {
			...joined,
			tasks: [
				{ id: "t-join", name: "edits_joined", interrupts: [], error: given },
			],
		};
		const server = Bun.serve({
			hostname: "127.0.0.1",
			port: 0,
			fetch: (request) => {
				const path = new URL(request.url).pathname;
				if (path.endsWith("/history")) return Response.json([failed]);
				if (path.endsWith("/state")) return Response.json(failed);
				if (path.endsWith("/runs")) return Response.json([]);
				return Response.json({
					run_id: "run-1",
					thread_id: "thread-1",
					status: "error",
					interrupts: {},
				});
			},
		});
		const followed = new FollowedRuns(records, () => new Date());
		await followed.end(
			{ url: `http://127.0.0.1:${server.port}`, headers: {} },
			{ ...run, byBench: false },
		);
		server.stop(true);
		expect(records.runs.get(run)).toMatchObject({
			status: "error",
			error: kept,
		});
		expect(records.activity.tail(1)[0]?.text).toBe(
			`run editor/r1 failed: ${kept}`,
		);
		records.close();
	},
);

/** A checkpoint id as LangGraph makes them: a UUID of version 6, its time in it. */
function idAt(time: string, tail: string): string {
	const ticks = (
		(BigInt(Date.parse(time)) + 12_219_292_800_000n) *
		10_000n
	).toString(16);
	return `${ticks.slice(0, 8)}-${ticks.slice(8, 12)}-6${ticks.slice(12)}-8000-${tail.padStart(12, "0")}`;
}

test.each([
	["the JS server's, its checkpoints unnamed", false],
	["the Python server's, its checkpoints' ids saying when", true],
])(
	"a run joined late is timed by its checkpoints, never by when its replay came: %s",
	async (_, isNamed) => {
		const { records } = recordsAt("gbench-run-late-");
		const late = { ...run, byBench: false };
		records.runs.create({
			...late,
			startedBy: "app",
			startedAt: "2026-12-11T10:00:00.000Z",
			worktree: "",
			commit: "",
		});
		const at = (seconds: number) => `2026-12-11T10:00:0${seconds}.000Z`;
		const checkpoint = (step: number, seconds: number, inside?: string) => ({
			event: "checkpoints",
			namespace: inside ? [inside] : [],
			data: {
				metadata: { step, source: "loop" },
				next: [],
				values: {},
				...(isNamed
					? {
							config: {
								configurable: {
									checkpoint_id: idAt(at(seconds), inside ? "1" : "0"),
								},
							},
						}
					: {}),
			},
		});
		const task = (id: string, name: string, inside?: string) => {
			const part = { event: "tasks", namespace: inside ? [inside] : [] };
			return [
				{ ...part, data: { id, name, input: {} } },
				{ ...part, data: { id, name, result: {} } },
			];
		};
		const [begun, ended] = task("t-write", "section_written");
		const inside = "section_written:t-write";
		async function* replay() {
			yield* [
				checkpoint(0, 0),
				...task("t-plan", "planned"),
				checkpoint(1, 1),
				begun,
				checkpoint(0, 1, inside),
				...task("t-in", "drafted", inside),
				checkpoint(1, 2, inside),
				ended,
				checkpoint(2, 2),
				...task("t-join", "edits_joined"),
				checkpoint(3, 3),
			] as never[];
		}
		const server = Bun.serve({
			hostname: "127.0.0.1",
			port: 0,
			fetch: (request) => {
				const path = new URL(request.url).pathname;
				if (path.endsWith("/history")) return Response.json(history);
				if (path.endsWith("/state")) return Response.json(history[0]);
				return Response.json({
					status: path.includes("/runs/") ? "success" : "idle",
					values: {},
					interrupts: {},
				});
			},
		});
		const followed = new FollowedRuns(
			records,
			() => new Date("2026-12-11T10:00:09Z"),
		);
		await followed.follow(
			{ url: `http://127.0.0.1:${server.port}`, headers: {} },
			late,
			replay(),
			true,
		);
		server.stop(true);
		const seconds = (time?: string) =>
			time && Date.parse(time) / 1_000 - Date.parse(at(0)) / 1_000;
		expect(
			records.tasks
				.list(late)
				.map((each) => [
					each.node,
					seconds(each.startedAt),
					seconds(each.endedAt),
				]),
		).toEqual([
			["planned", 0, 1],
			["section_written", 1, 2],
			["edits_joined", 2, 3],
			// the history holds no subgraph's checkpoint: not before the node it ran in, and no end
			["drafted", 1, isNamed ? 2 : undefined],
		]);
		expect(
			records.checkpoints
				.list(late)
				.filter(({ namespace }) => !namespace)
				.map(({ createdAt }) => seconds(createdAt)),
		).toEqual([0, 1, 2, 3]);
		records.close();
	},
);
