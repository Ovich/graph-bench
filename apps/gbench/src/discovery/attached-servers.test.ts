// D1: a graph_id attached from one server is refused, per graph, when a second server serves it too.
import { afterAll, expect, test } from "bun:test";
import { AttachedServers, type DiscoveryRecords } from "./attached-servers";

const scratchServers: Array<{ stop(force?: boolean): void }> = [];
afterAll(() => {
	for (const server of scratchServers) server.stop(true);
});

function scratchAgentServer(
	port: number,
	graphIds: string[],
	hostname = "127.0.0.1",
) {
	const server = Bun.serve({
		hostname,
		port,
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/ok") return Response.json({ ok: true });
			if (path === "/info")
				return Response.json({ langgraph_js_version: "0.0.0" });
			if (path === "/assistants/search")
				return Response.json(
					graphIds.map((graphId) => ({
						graph_id: graphId,
						assistant_id: `assistant-${graphId}`,
					})),
				);
			return new Response("not found", { status: 404 });
		},
	});
	scratchServers.push(server);
	return server;
}

function recordsInMemory(): DiscoveryRecords {
	const graphs = new Map<
		string,
		{ graphId: string; url: string; language: string; state: string }
	>();
	const servers = new Map<
		string,
		{ url: string; language: string; state: string }
	>();
	return {
		graphs: {
			list: () => [...graphs.values()],
			upsert: (row) => graphs.set(row.graphId, row),
			remove: (graphId) => {
				graphs.delete(graphId);
			},
		},
		servers: {
			list: () => [...servers.values()],
			upsert: (row) => servers.set(row.url, row),
			remove: (url) => {
				servers.delete(url);
			},
			moveTo: (from, to) => {
				const server = servers.get(from);
				if (server) {
					servers.delete(from);
					servers.set(to, { ...server, url: to });
				}
				for (const [id, graph] of graphs)
					if (graph.url === from) graphs.set(id, { ...graph, url: to });
			},
		},
		state: { setSchemas: () => undefined },
		activity: { add: () => 0 },
	};
}

test("a second server serving an attached graph_id attaches its other graphs and refuses that one", async () => {
	scratchAgentServer(4191, ["agent_js", "review_js"]);
	scratchAgentServer(4192, ["review_js", "other_js"]);
	const discovery = new AttachedServers(recordsInMemory(), {}, () => 0);
	await discovery.attach("http://127.0.0.1:4191", "attach");
	const second = await discovery.attach("http://127.0.0.1:4192", "attach");
	expect(second).toMatchObject({
		kind: "attached",
		attached: [{ graphId: "other_js" }],
		refused: [{ graphId: "review_js", attachedFrom: "http://127.0.0.1:4191" }],
	});
});

test("a server recorded down that answers after the instance restarts reads up, its graphs re-read and unmarked (R1)", async () => {
	scratchAgentServer(4193, ["review_js", "late_js"]);
	const url = "http://127.0.0.1:4193";
	const records = recordsInMemory();
	const marks: Array<{ graphId?: string; mark?: unknown }> = [];
	records.activity.add = (row) => {
		marks.push({ graphId: row.graphId, mark: row.mark });
		return marks.length;
	};
	records.servers.upsert({ url, language: "js", state: "cant-reach" });
	records.graphs.upsert({
		graphId: "review_js",
		url,
		language: "js",
		state: "cant-reach",
	});
	const restarted = new AttachedServers(records, {}, () => 0);
	expect((await restarted.check(url)).kind).toBe("up");
	expect(
		records.graphs.list().map((graph) => [graph.graphId, graph.state]),
	).toEqual([
		["review_js", "up"],
		["late_js", "up"],
	]);
	expect(marks).toContainEqual({ graphId: "review_js", mark: null });
	expect(marks).toContainEqual({ graphId: "late_js", mark: "new" });
});

test("an attach whose every graph is refused records no server (v2-F3)", async () => {
	scratchAgentServer(4195, ["only_js"]);
	scratchAgentServer(4196, ["only_js"]);
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach("http://127.0.0.1:4195", "attach");
	const refused = await discovery.attach("http://127.0.0.1:4196", "attach");
	expect(refused).toMatchObject({ kind: "attached", attached: [] });
	expect(records.servers.list().map((server) => server.url)).toEqual([
		"http://127.0.0.1:4195",
	]);
});

test("localhost:<port> is the loopback server already attached on that port, not a second one", async () => {
	scratchAgentServer(4199, ["alias_js"]);
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach("http://127.0.0.1:4199", "probe");
	const again = await discovery.attach("http://localhost:4199", "attach");
	expect(again).toMatchObject({ kind: "attached", refused: [] });
	expect(records.servers.list().map((server) => server.url)).toEqual([
		"http://127.0.0.1:4199",
	]);
});

test("a server a re-point leaves with no attached graph is no longer kept (v4-F2)", async () => {
	const left = scratchAgentServer(4197, ["moving_js"]);
	scratchAgentServer(4198, ["moving_js"]);
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach("http://127.0.0.1:4197", "attach");
	left.stop(true);
	await discovery.repoint("moving_js", "http://127.0.0.1:4198");
	expect(records.servers.list().map((server) => server.url)).toEqual([
		"http://127.0.0.1:4198",
	]);
	expect(discovery.serverUrls()).toEqual(["http://127.0.0.1:4198"]);
});

test("a server whose remaining graphs are all gone is dropped when a re-point leaves it (field-019#D16)", async () => {
	const left = scratchAgentServer(4200, ["kept_js", "gone_js"]);
	scratchAgentServer(4201, ["kept_js"]);
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach("http://127.0.0.1:4200", "attach");
	left.stop(true);
	const gone = records.graphs.list().find((row) => row.graphId === "gone_js");
	if (gone) records.graphs.upsert({ ...gone, state: "gone" });
	await discovery.repoint("kept_js", "http://127.0.0.1:4201");
	expect(records.servers.list().map((server) => server.url)).toEqual([
		"http://127.0.0.1:4201",
	]);
	expect(discovery.serverUrls()).toEqual(["http://127.0.0.1:4201"]);
});

test("detach removes a graph, then its server when none is left; an unknown target names what is attached (field-019#D16)", async () => {
	scratchAgentServer(4202, ["one_js", "two_js"]);
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach("http://127.0.0.1:4202", "attach");
	expect(discovery.detach("one_js")).toMatchObject({ kind: "detached" });
	expect(discovery.serverUrls()).toEqual(["http://127.0.0.1:4202"]);
	expect(discovery.detach("nothing_js")).toEqual({
		kind: "unknown-target",
		attached: ["http://127.0.0.1:4202"],
	});
	expect(discovery.detach("http://127.0.0.1:4202")).toMatchObject({
		kind: "detached",
		graphIds: ["two_js"],
	});
	expect(records.servers.list()).toEqual([]);
	expect(records.graphs.list()).toEqual([]);
});

test("the watch re-points a literal 127.0.0.1 attachment to [::1] when it serves the same graphs, never localhost (field-019#D17)", async () => {
	scratchAgentServer(4203, ["moved_js"], "::1");
	scratchAgentServer(4204, ["other_js"], "::1");
	const texts: string[] = [];
	const records = recordsInMemory();
	records.activity.add = (row) => {
		texts.push(row.text);
		return 0;
	};
	const moving = (url: string, graphId: string) => {
		records.servers.upsert({ url, language: "js", state: "up" });
		records.graphs.upsert({ graphId, url, language: "js", state: "up" });
	};
	moving("http://127.0.0.1:4203", "moved_js");
	moving("http://127.0.0.1:4204", "differs_js");
	moving("http://localhost:4203", "typed_js");
	const discovery = new AttachedServers(records, {}, () => 0);
	for (let tick = 0; tick < 4; tick++) {
		await discovery.check("http://127.0.0.1:4203");
		await discovery.check("http://127.0.0.1:4204");
		await discovery.check("http://localhost:4203");
	}
	const urlOf = (graphId: string) =>
		records.graphs.list().find((row) => row.graphId === graphId)?.url;
	expect(urlOf("moved_js")).toBe("http://[::1]:4203");
	expect(urlOf("differs_js")).toBe("http://127.0.0.1:4204");
	expect(urlOf("typed_js")).toBe("http://localhost:4203");
	expect(texts).toContain("moved_js: moved to http://[::1]:4203");
});

test("attach <graph> <url> is refused with D7's words while the graph's own URL answers and serves it, and moves when it is silent (field-019#D20 (3))", async () => {
	const left = scratchAgentServer(4205, ["stay_js"]);
	scratchAgentServer(4206, ["stay_js"]);
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach("http://127.0.0.1:4205", "attach");
	const refused = await discovery.repoint("stay_js", "http://127.0.0.1:4206");
	expect(refused).toMatchObject({
		kind: "attached",
		attached: [],
		refused: [{ graphId: "stay_js", attachedFrom: "http://127.0.0.1:4205" }],
	});
	expect(records.graphs.list().map((row) => row.url)).toEqual([
		"http://127.0.0.1:4205",
	]);
	expect(records.servers.list().map((row) => row.url)).toEqual([
		"http://127.0.0.1:4205",
	]);
	left.stop(true);
	const moved = await discovery.repoint("stay_js", "http://127.0.0.1:4206");
	expect(moved).toMatchObject({ kind: "attached" });
	expect(records.graphs.list().map((row) => row.url)).toEqual([
		"http://127.0.0.1:4206",
	]);
});

test("a server whose graphs are all gone is dropped with them wherever servers are read (field-019#D20 (1))", () => {
	const records = recordsInMemory();
	const gone = "http://[::1]:4207";
	records.servers.upsert({ url: gone, language: "js", state: "cant-reach" });
	for (const graphId of ["a_js", "b_js"])
		records.graphs.upsert({
			graphId,
			url: gone,
			language: "js",
			state: "gone",
		});
	const kept = "http://127.0.0.1:4207";
	records.servers.upsert({ url: kept, language: "js", state: "up" });
	records.graphs.upsert({
		graphId: "c_js",
		url: kept,
		language: "js",
		state: "up",
	});
	const discovery = new AttachedServers(records, {}, () => 0);
	expect(discovery.serverUrls()).toEqual([kept]);
	expect(records.servers.list().map((row) => row.url)).toEqual([kept]);
	expect(records.graphs.list().map((row) => row.graphId)).toEqual(["c_js"]);
});

test("the watch never re-points a server onto a row that is not its own, nor one with no graph (field-019#D20 (3))", async () => {
	scratchAgentServer(4208, ["own_js", "other_js"], "::1");
	const records = recordsInMemory();
	const v4 = "http://127.0.0.1:4208";
	const v6 = "http://[::1]:4208";
	records.servers.upsert({ url: v4, language: "js", state: "up" });
	records.graphs.upsert({
		graphId: "own_js",
		url: v4,
		language: "js",
		state: "up",
	});
	records.servers.upsert({ url: v6, language: "js", state: "up" });
	records.graphs.upsert({
		graphId: "other_js",
		url: v6,
		language: "js",
		state: "up",
	});
	const discovery = new AttachedServers(records, {}, () => 0);
	for (let tick = 0; tick < 4; tick++) await discovery.check(v4);
	expect(
		records.servers
			.list()
			.map((row) => row.url)
			.sort(),
	).toEqual([v4, v6].sort());
	expect(
		records.graphs.list().find((row) => row.graphId === "own_js")?.url,
	).toBe(v4);
});

test("detach <url> takes the server and every graph row, gone ones too; detach <graph> leaves none behind (field-019#D20 (4))", async () => {
	scratchAgentServer(4209, ["one_js", "two_js", "three_js"]);
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach("http://127.0.0.1:4209", "attach");
	for (const id of ["two_js", "three_js"]) {
		const row = records.graphs.list().find((each) => each.graphId === id);
		if (row) records.graphs.upsert({ ...row, state: "gone" });
	}
	expect(discovery.detach("one_js")).toMatchObject({ kind: "detached" });
	expect(records.graphs.list()).toEqual([]);
	expect(records.servers.list()).toEqual([]);
});
