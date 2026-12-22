// field-019#D16: `gbench detach` removes an attachment and keeps its runs readable; an unknown target is refused (exit 2).
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Records } from "../records";
import { attachVerb, detachVerb } from "./discovery-verbs";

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
	return { records, detach, url, context };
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

test("the attach refusal's next: lines, followed in order, end with the graph attached at the new URL (field-019#D20)", async () => {
	const holder = serveGraphs(0, ["moved_js"]);
	const target = serveGraphs(0, ["moved_js"]);
	const { records, detach, context } = attachedFolder();
	try {
		const attach = (...args: string[]) =>
			attachVerb(context, {
				verb: "attach",
				args,
				flags: {},
				folder: context.folder,
			});
		const from = `http://127.0.0.1:${holder.port}`;
		const to = `http://127.0.0.1:${target.port}`;
		await attach(from);
		const refused = await attach("moved_js", to);
		expect(refused.exit).toBe(EXIT.refused);
		expect(refused.text).toContain(
			`moved_js: not attached, already attached from ${from}`,
		);
		expect(refused.next.slice(0, 2)).toEqual([
			"gbench detach moved_js",
			`gbench attach moved_js ${to}`,
		]);
		expect((await detach("moved_js")).exit).toBe(0);
		expect((await attach("moved_js", to)).exit).toBe(0);
		expect(
			records.graphs.list().find((row) => row.graphId === "moved_js")?.url,
		).toBe(to);
		expect(records.servers.list().map((row) => row.url)).not.toContain(from);
	} finally {
		holder.stop(true);
		target.stop(true);
	}
});

test("CI-1: attach 127.0.0.1:<port> of a server the start probe recorded as localhost:<port> says it attached, exit 0, no detach next", async () => {
	const served = serveGraphs(0, ["probed_js"]);
	const { records, context } = attachedFolder();
	try {
		const byName = `http://localhost:${served.port}`;
		records.servers.upsert({
			url: byName,
			language: "js",
			state: "up",
			attachedBy: "probe",
		});
		records.graphs.upsert({
			graphId: "probed_js",
			url: byName,
			language: "js",
			state: "up",
		});
		const literal = `http://127.0.0.1:${served.port}`;
		for (const args of [[literal], ["probed_js", literal]]) {
			const answer = await attachVerb(context, {
				verb: "attach",
				args,
				flags: {},
				folder: context.folder,
			});
			expect({ args, exit: answer.exit, text: answer.text }).toEqual({
				args,
				exit: 0,
				text: expect.not.stringContaining("not attached"),
			});
			expect(answer.next.filter((line) => line.includes("detach"))).toEqual([]);
		}
		expect(
			records.graphs.list().find((row) => row.graphId === "probed_js")?.url,
		).toBe(byName);
	} finally {
		served.stop(true);
	}
});

function serveGraphs(port: number, graphIds: string[]) {
	return Bun.serve({
		hostname: "127.0.0.1",
		port,
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/ok") return Response.json({ ok: true });
			if (path === "/info")
				return Response.json({ langgraph_js_version: "0.0.0" });
			if (path === "/assistants/search")
				return Response.json(
					graphIds.map((id) => ({ graph_id: id, assistant_id: `a-${id}` })),
				);
			return new Response("no", { status: 404 });
		},
	});
}
