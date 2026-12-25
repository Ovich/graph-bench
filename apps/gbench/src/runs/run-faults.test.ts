// T12: every state a run is in is told truly, each proved by a fault injected into a miniature Agent Server: a slow
// start, a restart mid-run, an outage past every rejoin, a full disk; and a wait that ends on cut and unknown runs.
import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { processFaultLine } from "../lib/process-fault";
import { Records } from "../records";
import { FolderRuns } from "./folder-runs";
import { FollowedRuns } from "./followed-runs";
import { exitOfWait, waitForRun } from "./run-waiting";

type Mode = "slow" | "hold";

/** What the server holds; it outlives a restart only when the test keeps it. */
interface Held {
	threads: Set<string>;
	runs: Map<
		string,
		{
			thread_id: string;
			status: string;
			metadata?: unknown;
			created_at?: string;
		}
	>;
	created?: string;
}

/** A miniature Agent Server whose stream starts slow or holds open; `restart` comes back on the same port. */
function faultyServer(
	mode: Mode,
	held: Held = { threads: new Set(), runs: new Map() },
) {
	let release = () => {};
	const released = new Promise<void>((done) => {
		release = done;
	});
	const now = () => new Date().toISOString();
	const thread = (id: string) => ({
		thread_id: id,
		status: [...held.runs.values()].some(
			(run) => run.thread_id === id && run.status === "running",
		)
			? "busy"
			: "idle",
		created_at: now(),
		updated_at: now(),
		metadata: { graph_id: "g" },
		values: {},
	});
	const serve = (port = 0) =>
		Bun.serve({
			hostname: "127.0.0.1",
			port,
			idleTimeout: 0,
			fetch(request) {
				const [, area, id = "", under, runId, tail] = new URL(
					request.url,
				).pathname.split("/");
				if (area !== "threads") return new Response("no", { status: 404 });
				if (id === "search")
					return Response.json([...held.threads].map(thread));
				if (!id) {
					const made = crypto.randomUUID();
					held.threads.add(made);
					return Response.json(thread(made));
				}
				if (!held.threads.has(id)) return new Response("gone", { status: 404 });
				if (!under) return Response.json(thread(id));
				if (under === "state")
					return Response.json({
						values: {},
						next: [],
						tasks: [],
						metadata: {},
					});
				if (under === "history") return Response.json([]);
				if (runId === "stream") {
					const made = crypto.randomUUID();
					held.runs.set(made, {
						thread_id: id,
						status: "running",
						created_at: now(),
					});
					return new Response(
						new ReadableStream({
							async start(controller) {
								// Bun.serve sends its headers with the first byte: a comment, which names no run
								controller.enqueue(new TextEncoder().encode(":\n\n"));
								if (mode === "hold")
									controller.enqueue(
										new TextEncoder().encode(
											`event: metadata\ndata: ${JSON.stringify({ run_id: made })}\n\n`,
										),
									);
								await released;
								controller.close();
							},
						}),
						{
							headers: {
								"content-type": "text/event-stream",
								"content-location": `/threads/${id}/runs/${made}`,
							},
						},
					);
				}
				const run = runId ? held.runs.get(runId) : undefined;
				if (tail === "stream")
					return new Response(run ? "event: end\ndata: null\n\n" : "no", {
						status: run ? 200 : 404,
						headers: { "content-type": "text/event-stream" },
					});
				if (runId)
					return run
						? Response.json({
								run_id: runId,
								...run,
								created_at: held.created ?? run.created_at ?? now(),
								updated_at: now(),
							})
						: new Response("no run", { status: 404 });
				return Response.json(
					[...held.runs.entries()]
						.filter(([, each]) => each.thread_id === id)
						.map(([run_id, each]) => ({
							run_id,
							assistant_id: "a1",
							created_at: held.created ?? now(),
							updated_at: now(),
							...each,
						})),
				);
			},
		});
	let server = serve();
	const port = server.port as number;
	return {
		url: `http://127.0.0.1:${port}`,
		held,
		release,
		kill: () => server.stop(true),
		restart: () => {
			server = serve(port);
		},
	};
}

const servers: { kill(): void; release(): void }[] = [];
afterEach(() => {
	for (const server of servers.splice(0)) {
		server.release();
		server.kill();
	}
});

function runsOn(url: string) {
	const home = mkdtempSync(join(tmpdir(), "gbench-run-faults-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date();
	const records = Records.open(folder, { home, clock });
	records.recordings.start();
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "g", url, language: "js", state: "up" });
	const context = { folder, clock, authHeader: undefined, records };
	return {
		records,
		runs: new FolderRuns(records, context, { most: 2, pauseMs: 20 }),
	};
}

async function statusSettles(
	records: Records,
	run: { graphId: string; name: string },
) {
	for (let tries = 0; tries < 100; tries++) {
		const status = records.runs.get(run)?.status;
		if (status !== "running" && status !== "pending") return status;
		await Bun.sleep(50);
	}
	return records.runs.get(run)?.status;
}

test("a slow-starting run is recorded from its Content-Location before its first byte, never 'no server'", async () => {
	const server = faultyServer("slow");
	servers.push(server);
	const { records, runs } = runsOn(server.url);
	const started = await runs.start("g", {}, {});
	expect(started.recorded).toBe(true);
	const recorded = records.runs.get(started);
	expect(server.held.runs.has(recorded?.runId ?? "")).toBe(true);
	expect(recorded?.status).toBe("running");
}, 5_000);

test("a run starts when its server says it made it; by a clock gone wrong, when it was asked for", async () => {
	const server = faultyServer("hold");
	servers.push(server);
	const { records, runs } = runsOn(server.url);
	const first = records.runs.get(await runs.start("g", {}, {}));
	expect(first?.startedAt).toBe(
		server.held.runs.get(first?.runId ?? "")?.created_at ?? "none",
	);
	server.held.created = new Date(Date.now() - 60_000).toISOString();
	const askedAt = Date.now();
	const second = records.runs.get(await runs.start("g", {}, {}));
	expect(Date.parse(second?.startedAt ?? "")).toBeGreaterThanOrEqual(askedAt);
});

test("a server restarted mid-run, its thread lost, leaves the run unknown, never success", async () => {
	const server = faultyServer("hold");
	servers.push(server);
	const { records, runs } = runsOn(server.url);
	const started = await runs.start("g", {}, {});
	server.kill();
	server.held.threads.clear();
	server.held.runs.clear();
	server.restart();
	expect(await statusSettles(records, started)).toBe("unknown");
	expect(records.runs.get(started)?.error).toContain("lost");
	expect(exitOfWait[await runs.wait(started, 1_000)]).toBe(EXIT.failed);
});

test("an outage past every rejoin leaves the run waiting for its server, settled once it answers again", async () => {
	const server = faultyServer("hold");
	servers.push(server);
	const { records, runs } = runsOn(server.url);
	const started = await runs.start("g", {}, {});
	server.kill();
	await Bun.sleep(400);
	expect(records.runs.get(started)?.status).toBe("running");
	for (const run of server.held.runs.values()) run.status = "success";
	server.restart();
	await runs.observe(server.url);
	expect(await statusSettles(records, started)).toBe("success");
});

test("our own run its start gave up on is adopted once, under its own name, when its thread moves", async () => {
	const server = faultyServer("hold");
	servers.push(server);
	const { records, runs } = runsOn(server.url);
	const threadId = crypto.randomUUID();
	server.held.threads.add(threadId);
	server.held.created = new Date(Date.now() - 60_000).toISOString();
	server.held.runs.set("run-late", {
		thread_id: threadId,
		status: "success",
		metadata: {
			started_by: "graph-bench",
			gbench_run: "r7",
			gbench_folder: records.project.id,
		},
	});
	await runs.observe(server.url);
	await runs.observe(server.url);
	const kept = records.runs.list({ graphId: "g", limit: 10 });
	expect(kept.map((run) => [run.name, run.runId, run.byBench])).toEqual([
		["r7", "run-late", true],
	]);
});

test("a write the records refuse (a full disk) is kept as the process's fault, never read as a dropped stream", async () => {
	const { records } = runsOn("http://127.0.0.1:9");
	let full: unknown;
	try {
		new Database(":memory:").run("INSERT INTO nowhere VALUES (1)");
	} catch (error) {
		full = error;
	}
	records.runs.update = () => {
		throw full;
	};
	const followed = new FollowedRuns(records, () => new Date());
	async function* parts() {
		yield { id: "1", event: "values", namespace: [], data: {} };
	}
	await followed.follow(
		{ url: "http://127.0.0.1:9", headers: {} },
		{ graphId: "g", name: "r1", threadId: "t1", runId: "x", byBench: false },
		parts(),
	);
	expect(processFaultLine()).toContain("run g/r1: the records refused a write");
});

test("a wait ends on a cut or unknown run, exit 1, never waiting out its bound", async () => {
	for (const status of ["cut", "unknown"] as const) {
		const at = performance.now();
		const outcome = await waitForRun(
			{ status: () => status, parts: () => 0, unreachable: () => false },
			5_000,
		);
		expect(outcome).toBe(status);
		expect(exitOfWait[outcome]).toBe(EXIT.failed);
		expect(performance.now() - at).toBeLessThan(1_000);
	}
});
