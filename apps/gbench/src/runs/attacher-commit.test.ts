// A server one checkout attached and another only holds by the start probe: a run made on it outside the bench is of the
// attaching one's worktree, commit and branch, whichever checkout's watch sees it first.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Checkouts } from "../instance/checkouts";
import { git } from "../lib/git-fixture";
import { Records } from "../records";
import { FolderRuns } from "./folder-runs";

// after the attach: the watch looks at what moved since
const at = new Date(Date.now() + 60_000).toISOString();
const server = Bun.serve({
	port: 0,
	hostname: "127.0.0.1",
	idleTimeout: 0,
	fetch: (request) => {
		const { pathname } = new URL(request.url);
		if (pathname === "/threads/search")
			return Response.json([
				{
					thread_id: "t1",
					status: "idle",
					updated_at: at,
					metadata: { graph_id: "g" },
				},
			]);
		if (pathname.endsWith("/history")) return Response.json([]);
		if (pathname.endsWith("/runs"))
			return Response.json([
				{
					run_id: "outside-1",
					thread_id: "t1",
					assistant_id: "a1",
					status: "success",
					created_at: at,
					metadata: {},
				},
			]);
		return Response.json({ graph_id: "g", metadata: {}, values: {} });
	},
});
const url = `http://127.0.0.1:${server.port}`;
const opened: Records[] = [];
afterAll(() => {
	server.stop(true);
	for (const records of opened) records.close();
});

test.each(["the attaching one's", "the other one's"])(
	"a run on a server two checkouts hold is the attaching one's, %s watch first",
	async (first) => {
		const root = mkdtempSync(join(tmpdir(), "gbench-attacher-"));
		const a = join(root, "a");
		const b = join(root, "b");
		git(root, "init", "-q", "-b", "main", a);
		writeFileSync(join(a, "graph.ts"), "1\n");
		git(a, "add", ".");
		git(a, "commit", "-qm", "one");
		git(a, "worktree", "add", "-q", "-b", "other", b);
		writeFileSync(join(b, "graph.ts"), "2\n");
		git(b, "commit", "-qam", "two");
		const clock = () => new Date();
		const records = Records.open(a, { home: join(root, "home"), clock });
		opened.push(records);
		const page = { folder: a, clock, authHeader: undefined, records };
		const checkouts = new Checkouts(page, () => ({
			stop: () => {},
			startAttached: Promise.resolve(),
		}));
		records.recordings.start();
		const watches: Record<string, () => Promise<void>> = {};
		for (const [name, folder, attachedBy] of [
			["the attaching one's", a, "attach"],
			["the other one's", b, "probe"],
		] as const) {
			const context = await checkouts.answer(
				folder,
				"show",
				async (its) => its,
			);
			context.records.servers.upsert({
				url,
				language: "js",
				state: "up",
				attachedBy,
			});
			context.records.graphs.upsert({
				graphId: "g",
				url,
				language: "js",
				state: "up",
			});
			// its watch: the runs since its start are looked at
			const runs = new FolderRuns(context.records, context);
			watches[name] = () => runs.observe(url);
		}
		await watches[first]?.();
		for (const watch of Object.values(watches)) await watch();
		const [run] = records.runs.list({ limit: 2 });
		expect(run).toMatchObject({
			worktree: a,
			branch: "main",
			commit: git(a, "rev-parse", "HEAD").trim(),
		});
	},
);
