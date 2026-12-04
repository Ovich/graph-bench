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
		},
		activity: { add: () => 0 },
	};
}

test("a second server serving an attached graph_id attaches its other graphs and refuses that one", async () => {
	scratchAgentServer(4191, ["agent_js", "review_js"]);
	scratchAgentServer(4192, ["review_js", "other_js"]);
	const discovery = new AttachedServers(recordsInMemory(), {}, () => 0);
	await discovery.attach("http://127.0.0.1:4191");
	const second = await discovery.attach("http://127.0.0.1:4192");
	expect(second).toMatchObject({
		kind: "attached",
		attached: [{ graphId: "other_js" }],
		refused: [{ graphId: "review_js", attachedFrom: "http://127.0.0.1:4191" }],
	});
});
