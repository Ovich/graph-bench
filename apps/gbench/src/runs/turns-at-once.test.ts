// Turns sent the moment the last one answered (runs-cases-waves#D1): each run of a thread is kept, and each reads its own
// end, whatever the thread does when the bench looks. A stand-in server whose thread moves only as a run ends, as
// Python's does.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { FolderRuns } from "./folder-runs";

type ServedRun = {
	run_id: string;
	thread_id: string;
	status: "running" | "success" | "error";
	created_at: string;
	updated_at: string;
};

const START = Date.parse("2026-12-04T10:00:00Z");
/** The time `seconds` after the start, on the one clock the bench and the server share. */
const at = (seconds: number) => new Date(START + seconds * 1000).toISOString();
let nowS = 0;
const served = new Map<string, ServedRun>();
const threadMovedS = new Map<string, number>();
/** Ends the streams joined on a run. */
const enders = new Map<string, (() => void)[]>();

function runStarted(run: string, thread: string, seconds: number) {
	if (!threadMovedS.has(thread)) threadMovedS.set(thread, seconds);
	served.set(run, {
		run_id: run,
		thread_id: thread,
		status: "running",
		created_at: at(seconds),
		updated_at: at(seconds),
	});
}

function runEnded(
	run: string,
	seconds: number,
	status: "success" | "error" = "success",
) {
	const held = served.get(run) as ServedRun;
	Object.assign(held, { status, updated_at: at(seconds) });
	threadMovedS.set(held.thread_id, seconds);
	for (const end of enders.get(run) ?? []) end();
}

const runsOf = (thread: string) =>
	[...served.values()].filter((run) => run.thread_id === thread).reverse();

const threadOf = (thread: string) => ({
	thread_id: thread,
	status: runsOf(thread).some((run) => run.status === "running")
		? "busy"
		: runsOf(thread)[0]?.status === "error"
			? "error"
			: "idle",
	created_at: at(0),
	updated_at: at(threadMovedS.get(thread) ?? 0),
	metadata: { graph_id: "g" },
	values: {},
});

const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	idleTimeout: 0,
	async fetch(request) {
		const url = new URL(request.url);
		const [, , thread = "", under, runId, tail] = url.pathname.split("/");
		if (thread === "search") {
			const { limit, offset } = (await request.json()) as {
				limit: number;
				offset: number;
			};
			return Response.json(
				[...threadMovedS]
					.sort(([, a], [, b]) => b - a)
					.slice(offset, offset + limit)
					.map(([each]) => threadOf(each)),
			);
		}
		if (!under) return Response.json(threadOf(thread));
		if (under === "state")
			return Response.json({ values: {}, next: [], tasks: [], metadata: {} });
		if (under === "history") return Response.json([]);
		if (tail === "stream")
			return new Response(
				new ReadableStream({
					start(controller) {
						controller.enqueue(new TextEncoder().encode(":\n\n"));
						const end = () => controller.close();
						if (served.get(runId as string)?.status !== "running") end();
						else
							enders.set(runId as string, [
								...(enders.get(runId as string) ?? []),
								end,
							]);
					},
				}),
				{ headers: { "content-type": "text/event-stream" } },
			);
		if (runId)
			return Response.json({
				...served.get(runId),
				assistant_id: "a1",
				metadata: {},
			});
		// as both servers do: ten unless asked for more
		const from = Number(url.searchParams.get("offset") ?? 0);
		const most = Number(url.searchParams.get("limit") ?? 10);
		return Response.json(
			runsOf(thread)
				.slice(from, from + most)
				.map((run) => ({ ...run, assistant_id: "a1", metadata: {} })),
		);
	},
});
const url = `http://127.0.0.1:${server.port}`;
const root = mkdtempSync(join(tmpdir(), "gbench-turns-at-once-"));
const opened: Records[] = [];
afterAll(() => {
	server.stop(true);
	for (const records of opened) records.close();
});

beforeEach(() => {
	nowS = 0;
	served.clear();
	threadMovedS.clear();
	enders.clear();
});

/** A bench whose server is attached at second 0, its bench up unless said. */
function bench({ isBenchUp = true } = {}) {
	const folder = join(root, crypto.randomUUID(), "project");
	mkdirSync(folder, { recursive: true });
	const clock = () => new Date(START + nowS * 1000);
	const records = Records.open(folder, { home: join(folder, "home"), clock });
	opened.push(records);
	records.servers.upsert({
		url,
		language: "python",
		state: "up",
		attachedBy: "attach",
	});
	records.graphs.upsert({ graphId: "g", url, language: "python", state: "up" });
	if (isBenchUp) records.recordings.start();
	const runs = new FolderRuns(
		records,
		{ folder, clock, authHeader: undefined, records },
		{ most: 3, pauseMs: 20 },
	);
	const look = async (seconds: number) => {
		nowS = seconds;
		await runs.observe(url);
	};
	const kept = () =>
		Object.fromEntries(
			records.runs
				.list({ limit: 10_000 })
				.map((run) => [run.runId, run.status]),
		);
	/** What the records hold once it is this, or after 2 s. */
	const settlesAs = async (wanted: Record<string, string>) => {
		for (let i = 0; i < 100; i++) {
			if (Bun.deepEquals(kept(), wanted)) break;
			await Bun.sleep(20);
		}
		expect(kept() as Record<string, string>).toEqual(wanted);
	};
	return { records, look, kept, settlesAs };
}

test("a turn that answered while the next one already runs is ended, and the next is kept", async () => {
	const { look, settlesAs } = bench();
	runStarted("turn-1", "ana", 1);
	await look(2);
	runStarted("turn-2", "ana", 3);
	runEnded("turn-1", 3);
	await settlesAs({ "turn-1": "success" });
	await look(4);
	await settlesAs({ "turn-1": "success", "turn-2": "running" });
	runEnded("turn-2", 5);
	await settlesAs({ "turn-1": "success", "turn-2": "success" });
});

test("turns made while the bench still read an earlier one, other people's threads moving, are kept once it is read", async () => {
	const { look, settlesAs } = bench();
	runStarted("ana-1", "ana", 1);
	await look(2);
	runStarted("ben-1", "ben", 2);
	runEnded("ben-1", 3);
	runStarted("ana-2", "ana", 3);
	runEnded("ana-2", 4);
	// ana-1 is still read here: her thread waits, ben's is looked at
	await look(5);
	await look(6);
	runEnded("ana-1", 4);
	await settlesAs({ "ana-1": "success", "ben-1": "success" });
	await look(8);
	await settlesAs({
		"ana-1": "success",
		"ana-2": "success",
		"ben-1": "success",
	});
});

test("a first turn created between two looks that saw its thread empty and another's move is kept", async () => {
	const { look, settlesAs } = bench();
	threadMovedS.set("ana", 1);
	await look(2);
	runStarted("ana-1", "ana", 2.5);
	runStarted("ben-1", "ben", 3);
	runEnded("ben-1", 4);
	await look(5);
	runEnded("ana-1", 6);
	await look(7);
	await settlesAs({ "ana-1": "success", "ben-1": "success" });
});

test("each turn reads its own end: one that failed before one that answered, and the reverse", async () => {
	const { look, settlesAs } = bench();
	runStarted("failed", "ana", 1);
	runEnded("failed", 2, "error");
	runStarted("answered", "ana", 2);
	runEnded("answered", 3);
	runStarted("ben-answered", "ben", 1);
	runEnded("ben-answered", 2);
	runStarted("ben-failed", "ben", 2);
	runEnded("ben-failed", 3, "error");
	await look(4);
	await settlesAs({
		failed: "error",
		answered: "success",
		"ben-answered": "success",
		"ben-failed": "error",
	});
});

test("more turns and more people than a page of the server's lists are all kept", async () => {
	const { look, kept } = bench();
	for (let person = 0; person < 25; person++) {
		runStarted(`p${person}-1`, `p${person}`, 1);
		runEnded(`p${person}-1`, 2);
	}
	for (let turn = 1; turn <= 14; turn++) {
		runStarted(`long-${turn}`, "long", turn);
		runEnded(`long-${turn}`, turn);
	}
	await look(20);
	expect(Object.keys(kept())).toHaveLength(39);
});

test("a turn its server ran before the bench started, or before the attach, stays out when its thread goes on", async () => {
	const { records, look, settlesAs } = bench({ isBenchUp: false });
	runStarted("before-attach", "ana", -5);
	runEnded("before-attach", -4);
	runStarted("before-bench", "ana", 1);
	runEnded("before-bench", 2);
	await look(3);
	nowS = 4;
	records.recordings.start();
	runStarted("recorded", "ana", 5);
	runEnded("recorded", 6);
	await look(7);
	await settlesAs({ recorded: "success" });
});
