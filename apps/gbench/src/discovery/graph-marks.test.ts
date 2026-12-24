// A graph's mark over its server's comings and goings: never its server's silence, only what its recorded runs say: a thread
// that waits is never hidden by a server that answers again, this checkout's or another's.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ActivityMark } from "@graph-bench/contracts";
import { Records } from "../records";
import { openDiscovery } from "./attached-servers";
import { CANT_REACH_AFTER_MS, MISSES_BEFORE_DOWN } from "./consts";

const stops: (() => void)[] = [];
afterAll(() => {
	for (const stop of stops) stop();
});

function serve(port = 0) {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port,
		fetch: (request) =>
			new URL(request.url).pathname === "/assistants/search"
				? Response.json([{ graph_id: "review", assistant_id: "a" }])
				: Response.json({ ok: true, langgraph_js_version: "0" }),
	});
	stops.push(() => server.stop(true));
	return server;
}

function attached() {
	const home = mkdtempSync(join(tmpdir(), "gbench-marks-"));
	const folder = join(home, "one");
	mkdirSync(folder);
	let now = Date.parse("2026-12-19T10:00:00Z");
	const clock = () => new Date(now);
	const records = Records.open(folder, { home, clock });
	const discovery = openDiscovery(records, { authHeader: undefined, clock });
	return {
		records,
		discovery,
		run: (name: string, change: object) => {
			const run = { graphId: "review", name };
			records.runs.create({
				...run,
				threadId: name,
				runId: name,
				startedBy: "graph-bench",
				byBench: true,
				worktree: folder,
				commit: "c",
			});
			records.runs.update(run, change);
		},
		mark: (): ActivityMark | null | undefined =>
			records.activity
				.tail(100)
				.filter((row) => row.graphId === "review" && row.mark !== undefined)
				.at(-1)?.mark,
		/** Checked until it reads silent, past every grace. */
		async silent(url: string) {
			for (let tries = 0; tries <= MISSES_BEFORE_DOWN; tries++) {
				now += CANT_REACH_AFTER_MS;
				await discovery.check(url);
			}
		},
	};
}

test("a server that answers again: a thread that waits marks its graph still, a run under way too, none when none does", async () => {
	for (const [change, expected] of [
		[{ status: "interrupted", threadStatus: "interrupted" }, "interrupted"],
		[{ status: "running" }, "running"],
		[{ status: "success" }, "new"],
	] as const) {
		const server = serve();
		const { port } = server;
		const url = `http://127.0.0.1:${port}`;
		const { discovery, run, mark, silent } = attached();
		await discovery.attach(url, "attach");
		run("r1", change);
		server.stop(true);
		await silent(url);
		expect(mark()).toBe("new");
		serve(port);
		expect((await discovery.check(url)).kind).toBe("up");
		expect(mark()).toBe(expected);
	}
}, 30_000);

test("another checkout attaching its own server leaves the waiting thread's mark", async () => {
	const { records, run, mark } = attached();
	run("r1", { status: "interrupted", threadStatus: "interrupted" });
	const other = Records.at(records, `${records.project.folder}-two`);
	const url = `http://127.0.0.1:${serve().port}`;
	await openDiscovery(other, {
		authHeader: undefined,
		clock: () => new Date(),
	}).attach(url, "attach");
	expect(other.graphs.get("review")?.state).toBe("up");
	expect(mark()).toBe("interrupted");
});
