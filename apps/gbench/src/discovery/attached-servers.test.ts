// D1: a graph_id attached from one server is refused, per graph, when a second server serves it too.
import { afterAll, expect, test } from "bun:test";
import { AttachedServers, type DiscoveryRecords } from "./attached-servers";

const scratchServers: Array<{ stop(force?: boolean): void }> = [];
afterAll(() => {
	for (const server of scratchServers) server.stop(true);
});

function scratchAgentServer(port: number, graphIds: string[]) {
	scratchServers.push(
		Bun.serve({
			hostname: "127.0.0.1",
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
		}),
	);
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
		},
		servers: {
			list: () => [...servers.values()],
			upsert: (row) => servers.set(row.url, row),
			remove: (url) => {
				servers.delete(url);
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

test("a server a re-point leaves with no attached graph is no longer kept (v4-F2)", async () => {
	scratchAgentServer(4197, ["moving_js"]);
	scratchAgentServer(4198, ["moving_js"]);
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach("http://127.0.0.1:4197", "attach");
	await discovery.repoint("moving_js", "http://127.0.0.1:4198");
	expect(records.servers.list().map((server) => server.url)).toEqual([
		"http://127.0.0.1:4198",
	]);
	expect(discovery.serverUrls()).toEqual(["http://127.0.0.1:4198"]);
});
