// `/api/graphs/:id/structure`: a graph's definition from its server while it is up, else as last kept, and which; a run
// asks for the one of its time.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GraphStructure } from "@graph-bench/contracts";
import { Discovery } from "../discovery";
import { freeLoopbackPort } from "../lib/free-port";
import { Records } from "../records";
import { serveMachinery } from "./machinery-server";

const home = mkdtempSync(join(tmpdir(), "gbench-structure-route-"));
const folder = join(home, "project");
mkdirSync(folder);
const clock = () => new Date();
const records = Records.open(folder, { home, clock });
const port = freeLoopbackPort();
const context = { folder, clock, authHeader: undefined, records };
const page = serveMachinery({
	folder,
	pagePort: port,
	port,
	secret: "test-secret",
	verbContext: context,
	onStopAsked: () => {},
});

const drawn = (...nodes: string[]) => ({
	nodes: nodes.map((id) => ({ id })),
	edges: [],
});
let served = ["a"];
const agentServer = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch(request) {
		const { pathname } = new URL(request.url);
		if (pathname === "/ok") return Response.json({ ok: true });
		if (pathname === "/info")
			return Response.json({ langgraph_js_version: "1.2.0" });
		if (pathname === "/assistants/search")
			return Response.json([{ graph_id: "agent", assistant_id: "as-1" }]);
		if (pathname === "/assistants/as-1/graph")
			return Response.json(drawn(...served));
		return new Response("not found", { status: 404 });
	},
});
afterAll(() => {
	page.stop(true);
	agentServer.stop(true);
});

const structureOf = async (graphId: string, query = "") => {
	const response = await fetch(
		`http://localhost:${port}/api/graphs/${graphId}/structure${query}`,
	);
	return response.ok
		? ((await response.json()) as GraphStructure)
		: response.status;
};
const soon = async (isThere: () => boolean) => {
	for (let tries = 0; tries < 200 && !isThere(); tries++) await Bun.sleep(10);
	expect(isThere()).toBe(true);
};

test("a graph no server serves is drawn as its app wrote it, a run's by its time; one never drawn is not found", async () => {
	const [early, late] = [
		"2026-12-24T08:00:00.000Z",
		"2026-12-24T12:00:00.000Z",
	];
	const keep = (at: string, ...nodes: string[]) =>
		records.structures.keep(
			"app_graph",
			{ xray: drawn(...nodes), flat: drawn(nodes[0] ?? "") },
			at,
		);
	keep(early, "one", "one:in");
	keep(late, "two", "two:in");
	expect(await structureOf("app_graph")).toEqual({
		...drawn("two", "two:in"),
		from: "records",
		since: late,
	});
	expect(
		await structureOf("app_graph", "?xray=0&at=2026-12-24T09:00:00.000Z"),
	).toEqual({ ...drawn("one"), from: "records", since: early });
	expect(await structureOf("never_drawn")).toBe(404);
});

test("a served graph is kept at attach, answered live, kept again when it changed, and drawn from the records once its server is gone", async () => {
	const discovery = Discovery.open(records, context);
	const url = `http://127.0.0.1:${agentServer.port}`;
	expect((await discovery.attach(url, "attach")).kind).toBe("attached");
	const kept = () =>
		records.structures.at("agent", { xray: true })?.nodes.map(({ id }) => id);
	await soon(() => kept()?.[0] === "a");
	const live = (await structureOf("agent")) as GraphStructure;
	expect([live.from, typeof live.since]).toEqual(["server", "string"]);
	served = ["a", "b"];
	const changed = (await structureOf("agent")) as GraphStructure;
	expect([changed.nodes.length, changed.from, changed.since]).toEqual([
		2,
		"server",
		undefined,
	]);
	await soon(() => kept()?.length === 2);
	agentServer.stop(true);
	const after = (await structureOf("agent")) as GraphStructure;
	expect([after.nodes.length, after.from]).toEqual([2, "records"]);
});
