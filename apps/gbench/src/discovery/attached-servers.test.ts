// D1: a graph_id attached from one server is refused, per graph, when a second server serves it too.
import { afterAll, expect, test } from "bun:test";
import {
	AttachedServers,
	type DiscoveryRecords,
	isSameAgentServer,
} from "./attached-servers";
import { namedByLocalhost } from "./running-servers";

const scratchServers: Array<{ stop(force?: boolean): void }> = [];
afterAll(() => {
	for (const server of scratchServers) server.stop(true);
});

function scratchAgentServer(
	port: number,
	graphIds: string[],
	hostname = "127.0.0.1",
) {
	// loopback-guard: `hostname` is 127.0.0.1 or ::1, as each caller gives it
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
		activity: { add: () => 0, lastMarkOf: () => undefined },
	};
}

test("a second server serving an attached graph_id attaches its other graphs and refuses that one", async () => {
	const server4191 = scratchAgentServer(0, ["agent_js", "review_js"]);
	const p4191 = server4191.port;
	const server4192 = scratchAgentServer(0, ["review_js", "other_js"]);
	const p4192 = server4192.port;
	const discovery = new AttachedServers(recordsInMemory(), {}, () => 0);
	await discovery.attach(`http://127.0.0.1:${p4191}`, "attach");
	const second = await discovery.attach(`http://127.0.0.1:${p4192}`, "attach");
	expect(second).toMatchObject({
		kind: "attached",
		attached: [{ graphId: "other_js" }],
		refused: [
			{ graphId: "review_js", attachedFrom: `http://127.0.0.1:${p4191}` },
		],
	});
});

test("a server recorded down that answers after the instance restarts reads up, its graphs re-read and unmarked (R1)", async () => {
	const server4193 = scratchAgentServer(0, ["review_js", "late_js"]);
	const p4193 = server4193.port;
	const url = `http://127.0.0.1:${p4193}`;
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

test("a server the last bench left as reloading, stopped since, is recorded stopped at the first check", async () => {
	const server = scratchAgentServer(0, ["only_js"]);
	const url = `http://127.0.0.1:${server.port}`;
	await server.stop(true);
	const records = recordsInMemory();
	records.servers.upsert({ url, language: "js", state: "reloading" });
	const restarted = new AttachedServers(records, {}, () => Date.now());
	expect((await restarted.check(url)).kind).toBe("cant-reach");
	expect(records.servers.list()).toMatchObject([{ state: "cant-reach" }]);
});

test("an attach whose every graph is refused records no server (v2-F3)", async () => {
	const server4195 = scratchAgentServer(0, ["only_js"]);
	const p4195 = server4195.port;
	const server4196 = scratchAgentServer(0, ["only_js"]);
	const p4196 = server4196.port;
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach(`http://127.0.0.1:${p4195}`, "attach");
	const refused = await discovery.attach(`http://127.0.0.1:${p4196}`, "attach");
	expect(refused).toMatchObject({ kind: "attached", attached: [] });
	expect(records.servers.list().map((server) => server.url)).toEqual([
		`http://127.0.0.1:${p4195}`,
	]);
});

test("localhost:<port> is the loopback server already attached on that port, not a second one", async () => {
	const server4199 = scratchAgentServer(0, ["alias_js"]);
	const p4199 = server4199.port;
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach(`http://127.0.0.1:${p4199}`, "probe");
	const again = await discovery.attach(`http://localhost:${p4199}`, "attach");
	expect(again).toMatchObject({ kind: "attached", refused: [] });
	expect(records.servers.list().map((server) => server.url)).toEqual([
		`http://127.0.0.1:${p4199}`,
	]);
});

test("CI-1: an address names the same server as a recorded one under any loopback spelling of `localhost`, on the same port", () => {
	const same: Array<[recorded: string, typed: string]> = [
		["http://localhost:2024", "http://127.0.0.1:2024"],
		["http://127.0.0.1:2024", "http://localhost:2024"],
		["http://localhost:2024", "http://[::1]:2024"],
		["http://localhost:2024", "[::1]:2024"],
		["http://localhost:2024/", "localhost:2024"],
		["http://127.0.0.1:2024", "127.0.0.1:2024"],
		["http://127.0.0.1:2024", "2024"],
	];
	for (const [recorded, typed] of same)
		expect({
			recorded,
			typed,
			same: isSameAgentServer(recorded, typed),
		}).toEqual({ recorded, typed, same: true });
	const other: Array<[recorded: string, typed: string]> = [
		["http://localhost:2024", "http://127.0.0.1:2025"],
		// two literal loopbacks can be two servers (T91, field-019#D17): only `localhost` names either
		["http://127.0.0.1:2024", "http://[::1]:2024"],
		["http://localhost:2024", "http://example.test:2024"],
	];
	for (const [recorded, typed] of other)
		expect({
			recorded,
			typed,
			same: isSameAgentServer(recorded, typed),
		}).toEqual({ recorded, typed, same: false });
});

test("CI-1: attach 127.0.0.1:<port> while the watch renames the probe's row to localhost:<port> is the same server, never refused", async () => {
	const records = recordsInMemory();
	let renameDuringRead: (() => void) | undefined;
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/ok") return Response.json({ ok: true });
			if (path === "/info")
				return Response.json({ langgraph_js_version: "0.0.0" });
			if (path === "/assistants/search") {
				renameDuringRead?.();
				renameDuringRead = undefined;
				return Response.json([
					{ graph_id: "renamed_js", assistant_id: "assistant-renamed_js" },
				]);
			}
			return new Response("not found", { status: 404 });
		},
	});
	scratchServers.push(server);
	const literal = `http://127.0.0.1:${server.port}`;
	const byName = `http://localhost:${server.port}`;
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach(literal, "probe");
	renameDuringRead = () => records.servers.moveTo(literal, byName);
	const again = await discovery.attach(literal, "attach");
	expect(again).toMatchObject({ kind: "attached", refused: [] });
	expect(records.graphs.list().map((row) => row.url)).toEqual([byName]);
	expect(records.servers.list().map((row) => row.url)).toEqual([byName]);
	const repointed = await discovery.repoint("renamed_js", literal);
	expect(repointed).toMatchObject({ kind: "attached", refused: [] });
	expect(records.servers.list().map((row) => row.url)).toEqual([byName]);
});

test("a server a re-point leaves with no attached graph is no longer kept (v4-F2)", async () => {
	const left = scratchAgentServer(0, ["moving_js"]);
	const p4197 = left.port;
	const server4198 = scratchAgentServer(0, ["moving_js"]);
	const p4198 = server4198.port;
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach(`http://127.0.0.1:${p4197}`, "attach");
	left.stop(true);
	await discovery.repoint("moving_js", `http://127.0.0.1:${p4198}`);
	expect(records.servers.list().map((server) => server.url)).toEqual([
		`http://127.0.0.1:${p4198}`,
	]);
	expect(discovery.serverUrls()).toEqual([`http://127.0.0.1:${p4198}`]);
});

test("a server whose remaining graphs are all gone is dropped when a re-point leaves it (field-019#D16)", async () => {
	const left = scratchAgentServer(0, ["kept_js", "gone_js"]);
	const p4200 = left.port;
	const server4201 = scratchAgentServer(0, ["kept_js"]);
	const p4201 = server4201.port;
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach(`http://127.0.0.1:${p4200}`, "attach");
	left.stop(true);
	const gone = records.graphs.list().find((row) => row.graphId === "gone_js");
	if (gone) records.graphs.upsert({ ...gone, state: "gone" });
	await discovery.repoint("kept_js", `http://127.0.0.1:${p4201}`);
	expect(records.servers.list().map((server) => server.url)).toEqual([
		`http://127.0.0.1:${p4201}`,
	]);
	expect(discovery.serverUrls()).toEqual([`http://127.0.0.1:${p4201}`]);
});

test("detach removes a graph, then its server when none is left; an unknown target names what is attached (field-019#D16)", async () => {
	const server4202 = scratchAgentServer(0, ["one_js", "two_js"]);
	const p4202 = server4202.port;
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach(`http://127.0.0.1:${p4202}`, "attach");
	expect(discovery.detach("one_js")).toMatchObject({ kind: "detached" });
	expect(discovery.serverUrls()).toEqual([`http://127.0.0.1:${p4202}`]);
	expect(discovery.detach("nothing_js")).toEqual({
		kind: "unknown-target",
		attached: [`http://127.0.0.1:${p4202}`],
	});
	expect(discovery.detach(`http://127.0.0.1:${p4202}`)).toMatchObject({
		kind: "detached",
		graphIds: ["two_js"],
	});
	expect(records.servers.list()).toEqual([]);
	expect(records.graphs.list()).toEqual([]);
});

test("the watch re-points a literal 127.0.0.1 attachment to [::1] when it serves the same graphs, never localhost (field-019#D17)", async () => {
	const server4203 = scratchAgentServer(0, ["moved_js"], "::1");
	const p4203 = server4203.port;
	const server4204 = scratchAgentServer(0, ["other_js"], "::1");
	const p4204 = server4204.port;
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
	moving(`http://127.0.0.1:${p4203}`, "moved_js");
	moving(`http://127.0.0.1:${p4204}`, "differs_js");
	moving(`http://localhost:${p4203}`, "typed_js");
	const discovery = new AttachedServers(records, {}, () => 0);
	for (let tick = 0; tick < 4; tick++) {
		await discovery.check(`http://127.0.0.1:${p4203}`);
		await discovery.check(`http://127.0.0.1:${p4204}`);
		await discovery.check(`http://localhost:${p4203}`);
	}
	const urlOf = (graphId: string) =>
		records.graphs.list().find((row) => row.graphId === graphId)?.url;
	expect(urlOf("moved_js")).toBe(`http://[::1]:${p4203}`);
	expect(urlOf("differs_js")).toBe(`http://127.0.0.1:${p4204}`);
	expect(urlOf("typed_js")).toBe(`http://localhost:${p4203}`);
	expect(texts).toContain(`moved_js: moved to http://[::1]:${p4203}`);
});

test("attach <graph> <url> is refused with D7's words while the graph's own URL answers and serves it, and moves when it is silent (field-019#D20 (3))", async () => {
	const left = scratchAgentServer(0, ["stay_js"]);
	const p4205 = left.port;
	const server4206 = scratchAgentServer(0, ["stay_js"]);
	const p4206 = server4206.port;
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach(`http://127.0.0.1:${p4205}`, "attach");
	const refused = await discovery.repoint(
		"stay_js",
		`http://127.0.0.1:${p4206}`,
	);
	expect(refused).toMatchObject({
		kind: "attached",
		attached: [],
		refused: [
			{ graphId: "stay_js", attachedFrom: `http://127.0.0.1:${p4205}` },
		],
	});
	expect(records.graphs.list().map((row) => row.url)).toEqual([
		`http://127.0.0.1:${p4205}`,
	]);
	expect(records.servers.list().map((row) => row.url)).toEqual([
		`http://127.0.0.1:${p4205}`,
	]);
	left.stop(true);
	const moved = await discovery.repoint("stay_js", `http://127.0.0.1:${p4206}`);
	expect(moved).toMatchObject({ kind: "attached" });
	expect(records.graphs.list().map((row) => row.url)).toEqual([
		`http://127.0.0.1:${p4206}`,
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
	const server4208 = scratchAgentServer(0, ["own_js", "other_js"], "::1");
	const p4208 = server4208.port;
	const records = recordsInMemory();
	const v4 = `http://127.0.0.1:${p4208}`;
	const v6 = `http://[::1]:${p4208}`;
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
	const server4209 = scratchAgentServer(0, ["one_js", "two_js", "three_js"]);
	const p4209 = server4209.port;
	const records = recordsInMemory();
	const discovery = new AttachedServers(records, {}, () => 0);
	await discovery.attach(`http://127.0.0.1:${p4209}`, "attach");
	for (const id of ["two_js", "three_js"]) {
		const row = records.graphs.list().find((each) => each.graphId === id);
		if (row) records.graphs.upsert({ ...row, state: "gone" });
	}
	expect(discovery.detach("one_js")).toMatchObject({ kind: "detached" });
	expect(records.graphs.list()).toEqual([]);
	expect(records.servers.list()).toEqual([]);
});

test("T91: the start probe leaves another folder's server alone, though [::1]:2024 named localhost reaches it on 127.0.0.1", async () => {
	// as a Linux runner read it: the other checkout's server, reload on, listening on 127.0.0.1 only
	const elsewhere = {
		urls: ["http://localhost:2999", "http://127.0.0.1:2999"],
		folder: "/elsewhere/examples/js-graph",
		reloads: true,
	};
	const listening = [{ pid: 2748, url: "http://127.0.0.1:2999", port: 2999 }];
	const discovery = new AttachedServers(
		recordsInMemory(),
		{},
		() => 0,
		["127.0.0.1:2999", "[::1]:2999"],
		() => false,
		() => null,
		"/here",
		async () => [elsewhere],
		(addresses) => namedByLocalhost(addresses, Promise.resolve(listening)),
	);
	const tried: string[] = [];
	discovery.attach = (async (address: string) => {
		tried.push(address);
		return undefined;
	}) as unknown as typeof discovery.attach;
	await discovery.attachFound(true);
	expect(tried).toEqual([]);
});

test("GBENCH_NO_DISCOVER: no server is looked for", async () => {
	const before = process.env.GBENCH_NO_DISCOVER;
	process.env.GBENCH_NO_DISCOVER = "1";
	try {
		const discovery = new AttachedServers(recordsInMemory(), {}, () => 0);
		const tried: string[] = [];
		discovery.attach = (async (address: string) => {
			tried.push(address);
			return undefined;
		}) as unknown as typeof discovery.attach;
		expect(await discovery.attachFound(true)).toEqual({ own: [], unknown: [] });
		expect(tried).toEqual([]);
	} finally {
		if (before === undefined) delete process.env.GBENCH_NO_DISCOVER;
		else process.env.GBENCH_NO_DISCOVER = before;
	}
});

test("V3-3: a check answered after another marked the server down records it back, never leaves it down while it answers", async () => {
	// the first /ok is answered late, the second at once as unhealthy, every later one up: two checks under way together
	let oks = 0;
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/ok") {
				oks += 1;
				if (oks === 1) await Bun.sleep(300);
				else if (oks === 2) return new Response("down", { status: 500 });
				return Response.json({ ok: true });
			}
			if (path === "/info")
				return Response.json({ langgraph_js_version: "0.0.0" });
			if (path === "/assistants/search")
				return Response.json([
					{ graph_id: "flap_js", assistant_id: "assistant-flap_js" },
				]);
			return new Response("not found", { status: 404 });
		},
	});
	scratchServers.push(server);
	const url = `http://127.0.0.1:${server.port}`;
	const records = recordsInMemory();
	const texts: string[] = [];
	records.activity.add = (row) => texts.push(row.text);
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({
		graphId: "flap_js",
		url,
		language: "js",
		state: "up",
	});
	const discovery = new AttachedServers(records, {}, () => Date.now());
	// the watch's check, sent first and answered last; a brief's, sent after it, finds the server unhealthy
	const watched = discovery.check(url);
	await Bun.sleep(50);
	expect((await discovery.check(url, Number.MAX_SAFE_INTEGER)).kind).toBe(
		"unhealthy",
	);
	expect((await watched).kind).toBe("up");
	expect((await discovery.check(url)).kind).toBe("up");
	// the records follow the server's last answer, as bare gbench, doctor and the page read them
	expect(records.servers.list()).toMatchObject([{ state: "up" }]);
	expect(texts.at(-1)).toBe(`${url} back`);
});

test("V3-13: the down mark a server's silence sets says so (markCause server-silent), so the page never reads it as a failed run", async () => {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: (request) =>
			new URL(request.url).pathname === "/ok"
				? new Response("down", { status: 500 })
				: new Response("not found", { status: 404 }),
	});
	scratchServers.push(server);
	const url = `http://127.0.0.1:${server.port}`;
	const records = recordsInMemory();
	const rows: Array<{ graphId?: string; mark?: unknown; markCause?: unknown }> =
		[];
	records.activity.add = (row) =>
		rows.push({
			graphId: row.graphId,
			mark: row.mark,
			markCause: row.markCause,
		});
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({
		graphId: "ran_js",
		url,
		language: "js",
		state: "up",
	});
	const discovery = new AttachedServers(records, {}, () => Date.now());
	expect((await discovery.check(url)).kind).toBe("unhealthy");
	expect(rows).toContainEqual({
		graphId: "ran_js",
		mark: "down",
		markCause: "server-silent",
	});
});
