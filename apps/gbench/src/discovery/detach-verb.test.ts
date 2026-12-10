// field-019#D16: `gbench detach` removes an attachment and keeps its runs readable; an unknown target is refused (exit 2).
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { detachVerb } from "./discovery-verbs";

function attachedFolder() {
	const home = mkdtempSync(join(tmpdir(), "gbench-detach-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-10T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	const url = "http://127.0.0.1:2024";
	records.servers.upsert({
		url,
		language: "js",
		state: "up",
		attachedBy: "attach",
	});
	for (const graphId of ["a_js", "b_js"])
		records.graphs.upsert({ graphId, url, language: "js", state: "up" });
	records.runs.create({
		graphId: "a_js",
		name: "r1",
		threadId: "t",
		runId: "x",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
	});
	const context = { folder, clock, authHeader: undefined, records };
	const detach = (...args: string[]) =>
		detachVerb(context, { verb: "detach", args, flags: {}, folder });
	return { records, detach, url };
}

test("detach <graph> removes the graph, then <url> the server, and the run stays readable", async () => {
	const { records, detach, url } = attachedFolder();
	const graph = await detach("a_js");
	expect(graph.exit).toBe(0);
	expect(graph.text).toBe("detached a_js · its 1 runs stay readable");
	expect(records.graphs.list().map((row) => row.graphId)).toEqual(["b_js"]);
	const server = await detach(url);
	expect(server.text).toBe(`detached ${url} · its 0 runs stay readable`);
	expect(records.servers.list()).toEqual([]);
	expect(records.graphs.list()).toEqual([]);
	expect(records.runs.get({ graphId: "a_js", name: "r1" })).toBeDefined();
});

test("an unknown target exits 2 with the attached servers as next", async () => {
	const { detach } = attachedFolder();
	const answer = await detach("nothing_js");
	expect(answer.exit).toBe(2);
	expect(answer.next[0]).toContain("detach");
});
