// What the first command after a start says of the servers: as they answer now, never as the last instance left them; and
// the server this checkout runs attached by itself, whatever its port. Scratch servers only.
import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { briefVerb, Discovery } from "../discovery";
import { runningServers } from "../discovery/running-servers";
import { scratchRepository } from "../lib/git-fixture";
import type { VerbContext } from "../lib/verb-handler";
import { Records } from "../records";
import { runVerb, showVerb, waitVerb } from "../runs";
import { Checkouts } from "./checkouts";
import { serveAgent } from "./fixtures/agent-server";
import { devServer } from "./fixtures/dev-server-process";
import { startServerWatch } from "./server-watch";
import type { InstanceContext } from "./verb-routes";

const before = process.env.GBENCH_NO_DISCOVER;
beforeEach(() => {
	delete process.env.GBENCH_NO_DISCOVER;
});
const stops: (() => unknown)[] = [];
afterEach(async () => {
	if (before !== undefined) process.env.GBENCH_NO_DISCOVER = before;
	await Promise.all(stops.splice(0).map((stop) => stop()));
});
afterAll(() => {
	if (before !== undefined) process.env.GBENCH_NO_DISCOVER = before;
});

/** An instance's checkouts over a project's records, started again as often as asked. */
function bench(
	folder: string,
	looks: Pick<
		VerbContext<Records>,
		"defaultServers" | "listening" | "runningServers"
	> = {},
) {
	const home = mkdtempSync(join(tmpdir(), "gbench-first-"));
	const clock = () => new Date();
	return {
		start() {
			const records = Records.open(folder, { home, clock });
			const page: InstanceContext = {
				folder,
				clock,
				authHeader: undefined,
				records,
				defaultServers: [],
				runningServers: () => Promise.resolve([]),
				...looks,
			};
			const checkouts: Checkouts = new Checkouts(page, (context, isFirst) =>
				startServerWatch(context, undefined, {
					attaches: true,
					defaults: () => !checkouts.several(),
					isFirst,
				}),
			);
			const stop = () => {
				checkouts.leaveAll();
				records.close();
			};
			stops.push(stop);
			return {
				checkouts,
				records,
				stop() {
					stops.splice(stops.indexOf(stop), 1);
					stop();
				},
				brief: (from = folder, args: string[] = []) =>
					checkouts.answer(from, "brief", (context) =>
						briefVerb(context, {
							verb: "brief",
							args,
							flags: {},
							folder: from,
						}),
					),
			};
		},
	};
}

function scratchFolder(): string {
	const folder = join(mkdtempSync(join(tmpdir(), "gbench-first-")), "app");
	mkdirSync(folder);
	return folder;
}

/** A repository whose main checkout, and each worktree, has a server to run. */
function served() {
	const { scratch, main, worktree } = scratchRepository();
	const config = (folder: string) => {
		writeFileSync(
			join(folder, "langgraph.json"),
			'{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}',
		);
		return folder;
	};
	return {
		scratch,
		main: config(main),
		worktree: (name: string) => config(worktree(name)),
	};
}

/** The person's yes a graph's first run needs with no cap set (CLI decision 2): these servers are stand-ins, $0. */
const STAND_IN_OK = "a stand-in server, nothing paid";

const stateOf = (records: Records, url: string) =>
	records.servers.list().find((server) => server.url === url)?.state;

test("a server stopped while no bench ran is not up in the first brief, nor in the page's first state", async () => {
	const server = serveAgent("agent");
	const { start } = bench(scratchFolder());
	const first = start();
	expect((await first.brief(undefined, [server.url])).text).toContain("  up");
	first.stop();
	server.stop();
	const second = start();
	expect(stateOf(second.records, server.url)).toBe("up");
	const told = await second.brief();
	expect(told.text).toContain(`can't reach ${server.url}`);
	// IS-3: down, it calls no graph not served: what it served when last seen, no time this bench could not know
	expect(told.text).not.toContain("not served now");
	expect(told.text).toContain("  last seen serving 1 graph\n");
	second.stop();
	const third = start();
	third.records.servers.upsert({
		url: server.url,
		language: "js",
		state: "up",
	});
	third.checkouts.resume(third.records.project.folder);
	await third.checkouts.checked();
	expect(stateOf(third.records, server.url)).toBe("cant-reach");
}, 30_000);

test("V1-22: the brief's envelope carries what its text says of capture: each served server's state, the store's idle reason", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const folder = scratchFolder();
	const first = bench(folder).start();
	await first.brief(undefined, [server.url]);
	first.records.recordings.start();
	writeFileSync(join(folder, "gbench.json"), '{"tags": 7}');
	const told = await first.brief();
	const data = told.data as {
		servers: { url: string; capture?: { kind: string } }[];
		recording: { on: boolean; storeIdle?: string };
	};
	expect(told.text).toContain("capture off");
	expect(data.servers.find(({ url }) => url === server.url)?.capture).toEqual({
		kind: "off",
	});
	expect(data.recording.storeIdle).toContain("tags is the path of a program");
	expect(told.text).toContain(
		`store capture idle: ${data.recording.storeIdle}`,
	);
}, 30_000);

test("a server back since the last bench is up in the first brief, and a run is not refused", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const { start } = bench(scratchFolder());
	const first = start();
	await first.brief(undefined, [server.url]);
	for (const list of [first.records.servers, first.records.graphs] as const)
		for (const row of list.list())
			(list.upsert as (row: object) => void)({ ...row, state: "cant-reach" });
	first.stop();
	const second = start();
	const state = await second.checkouts.answer(
		second.records.project.folder,
		"run",
		async (context) => context.records.graphs.get("agent")?.state,
	);
	expect(state).toBe("up");
	expect((await second.brief()).text).toContain(`${server.url}  js  up`);
}, 30_000);

test("a server that stops between two briefs, or hangs, is never up in the next one", async () => {
	// what the server does with a request: answer, hold the graphs' list until let go, or never answer in time
	let mode: "answers" | "holds" | "hangs" = "answers";
	const held = Promise.withResolvers<void>();
	const arrived = {
		held: Promise.withResolvers<void>(),
		hung: Promise.withResolvers<void>(),
	};
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		idleTimeout: 0,
		fetch: async (request) => {
			if (mode === "hangs") {
				arrived.hung.resolve();
				await Bun.sleep(20_000);
			}
			const isGraphs = new URL(request.url).pathname === "/assistants/search";
			if (mode === "holds" && isGraphs) {
				arrived.held.resolve();
				await held.promise;
			}
			return isGraphs
				? Response.json([{ graph_id: "agent", assistant_id: "a" }])
				: Response.json({ ok: true, langgraph_js_version: "0" });
		},
	});
	stops.push(() => {
		held.resolve();
		return server.stop(true);
	});
	const url = `http://127.0.0.1:${server.port}`;
	const folder = scratchFolder();
	const { brief, checkouts } = bench(folder).start();
	expect((await brief(undefined, [url])).text).toContain(`${url}  js  up`);
	// a check sent before it hangs, as the watch's tick may be: it answered, its graphs' list comes once the next brief has asked
	mode = "holds";
	const { early } = await checkouts.answer(
		folder,
		"brief",
		async (context) => ({
			early: Discovery.open(context.records, context).check(url),
		}),
	);
	await arrived.held.promise;
	mode = "hangs";
	const told = brief();
	// the brief's own check has reached it: the earlier one's answer comes after the brief asked
	await arrived.hung.promise;
	held.resolve();
	expect((await early).kind).toBe("up");
	const answer = await told;
	expect(answer.text).toContain(`${url}  js  does not answer now`);
	expect(answer.next.join()).not.toContain("gbench run");
	// V8-10: its read is the next line, never only the person's yes
	expect(answer.next).toContain(`gbench doctor --url ${url}`);
}, 30_000);

test("the one server a checkout runs is attached by itself and said so; another checkout's never, at a default address either", async () => {
	const { scratch, main, worktree } = served();
	const fix = worktree("fix");
	const ofMain = await devServer(main);
	stops.push(ofMain.stop);
	const { start } = bench(main, {
		defaultServers: [ofMain.url],
		runningServers: () => runningServers(basename(scratch)),
	});
	const { brief, checkouts } = start();
	// alone, at the default address: main's server is not the worktree's
	const alone = await brief(fix);
	expect(alone.text).toContain("nothing attached");
	expect(alone.next.join()).not.toContain(ofMain.url);
	const told = await brief(main);
	expect(told.text).toContain(`${ofMain.url}  js  up`);
	expect(told.text).toContain(
		`attached agent from ${ofMain.url} (running from this checkout)`,
	);
	expect((await brief(main)).text).not.toContain("running from this checkout");
	// a server started later, with several checkouts in use
	const ofFix = await devServer(fix);
	stops.push(ofFix.stop);
	const toldFix = (await brief(fix)).text;
	expect(toldFix).toContain(`${ofFix.url}  js  up`);
	expect(toldFix).not.toContain(ofMain.url);
	expect(checkouts.ownerOf(ofFix.url)).toBe(fix);
	expect(checkouts.ownerOf(ofMain.url)).toBe(main);
}, 60_000);

test("the attach is said after a busy day too: more happened since the last brief than one lists", async () => {
	const { main } = served();
	const server = await devServer(main);
	stops.push(server.stop);
	const { start } = bench(main, {
		runningServers: async () => [{ urls: [server.url], folder: main }],
	});
	const { brief, records } = start();
	for (let at = 0; at < 300; at++)
		records.activity.add({ kind: "event", act: false, text: `event ${at}` });
	expect((await brief()).text).toContain("(running from this checkout)");
}, 30_000);

test("a server found by itself and recorded at a loopback address is named by localhost, one server still", async () => {
	const { main } = served();
	const server = await devServer(main);
	stops.push(server.stop);
	const { start } = bench(main);
	const { brief, records } = start();
	const url = server.url.replace("localhost", "127.0.0.1");
	records.servers.upsert({
		url,
		language: "js",
		state: "up",
		attachedBy: "probe",
	});
	records.graphs.upsert({ graphId: "agent", url, language: "js", state: "up" });
	const { text } = await brief();
	expect(text).toContain(`${server.url}  js  up\n  agent\n`);
	expect(text).not.toContain(url);
	expect(records.servers.list()).toHaveLength(1);
	expect(records.graphs.list().map((graph) => graph.url)).toEqual([server.url]);
	// typed at the other form, it is the same one
	await brief(main, [url]);
	expect(records.servers.list()).toHaveLength(1);
}, 30_000);

test("a run whose server has just stopped says it can't be reached, not that it was refused", async () => {
	const server = serveAgent("agent");
	const folder = scratchFolder();
	const { brief, checkouts } = bench(folder).start();
	await brief(undefined, [server.url]);
	server.stop();
	const answer = await checkouts.answer(folder, "run", (context) =>
		runVerb(context, {
			verb: "run",
			args: ["agent"],
			flags: { ok: STAND_IN_OK },
			inputText: "{}",
			folder,
		}),
	);
	expect(answer.text).toContain(`can't reach ${server.url} (agent)`);
	expect(answer.text).not.toContain("refused");
	expect(answer.exit).toBe(5);
}, 30_000);

test("several servers of one checkout are named, none attached; one whose folder is not known is named too", async () => {
	const { scratch, main } = scratchRepository();
	const graph = join(main, "packages", "graph");
	const [one, two] = [
		await devServer(main, "one"),
		await devServer(graph, "two"),
	];
	stops.push(one.stop, two.stop);
	const found = () => runningServers(basename(scratch));
	const { brief, records } = bench(main, { runningServers: found }).start();
	const told = await brief();
	expect(told.text).toContain("several servers run from this checkout");
	// T47: a printed path has forward slashes on every OS
	expect(told.text).toContain(`${two.url}  packages/graph`);
	expect([...told.next].sort()).toEqual(
		[`gbench attach ${one.url}`, `gbench attach ${two.url}`].sort(),
	);
	expect(records.servers.list()).toEqual([]);
	const unknown = await bench(main, {
		runningServers: async () => [{ urls: [one.url] }],
	})
		.start()
		.brief();
	expect(unknown.text).toContain(`${one.url} runs too, its folder not known`);
	expect(unknown.next.at(-1)).toBe(`gbench attach ${one.url}`);
}, 60_000);

test("a process list that could not be read is not known, never none: no server to start is proposed; read again, the server is attached", async () => {
	const { main } = served();
	const server = await devServer(main);
	stops.push(server.stop);
	let isLate = true;
	const { brief, records } = bench(main, {
		runningServers: async () => {
			if (isLate) throw new Error("powershell.exe: no answer in time");
			return [{ urls: [server.url], folder: main }];
		},
		listening: async () => [{ port: 2024 }],
	}).start();
	const told = await brief();
	expect(told.text).toContain(
		"nothing attached; this machine's process list could not be read, so a server may be running",
	);
	expect(told.text).not.toContain("no Agent Server found");
	// where the list can never be read, its server is attached by its address
	expect(told.next).toEqual(["gbench", "gbench attach <url>"]);
	expect(records.servers.list()).toEqual([]);
	isLate = false;
	expect((await brief()).text).toContain(`${server.url}  js  up`);
}, 30_000);

test("the usual port held by no server found: looked for once more, and attached; another program's there, the next port is proposed", async () => {
	const { main } = served();
	const server = await devServer(main);
	stops.push(server.stop);
	let looksLeft = Number.POSITIVE_INFINITY;
	const { brief } = bench(main, {
		runningServers: async () =>
			looksLeft-- > 0 ? [] : [{ urls: [server.url], folder: main }],
		listening: async () => [{ port: 2024 }],
	}).start();
	expect((await brief()).text).toContain("no Agent Server found");
	// it began to listen just after a brief's first look
	looksLeft = 1;
	expect((await brief()).text).toContain(`${server.url}  js  up`);
	const { main: other } = served();
	const none = await bench(other, {
		runningServers: async () => [],
		listening: async () => [{ port: 2024 }],
	})
		.start()
		.brief();
	expect(none.text).toContain("no Agent Server found for this checkout");
	expect(none.next.join()).toContain("--port 2025");
}, 30_000);

test("a version's server run from this checkout, and any while GBENCH_NO_DISCOVER is set, is not attached", async () => {
	const { scratch, main } = served();
	const server = await devServer(main);
	stops.push(server.stop);
	const found = () => runningServers(basename(scratch));
	const { brief, records } = bench(main, { runningServers: found }).start();
	process.env.GBENCH_NO_DISCOVER = "1";
	expect((await brief()).text).toContain("nothing attached");
	delete process.env.GBENCH_NO_DISCOVER;
	records.versions.put({
		name: "v1",
		ref: "main",
		commit: "c",
		worktree: main,
		original: false,
	});
	records.versions.serving("v1", {
		port: Number(new URL(server.url).port),
		pid: 1,
		copied: [],
		log: "",
	});
	expect((await brief()).text).toContain("nothing attached");
	expect(
		Discovery.open(records, {
			authHeader: undefined,
			clock: () => new Date(),
		}).isEmpty(),
	).toBe(true);
}, 60_000);

test("a run asked while the watch's last check said its server is down asks it again, and runs", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const folder = scratchFolder();
	const { brief, checkouts, records } = bench(folder).start();
	await brief(undefined, [server.url]);
	records.recordings.start();
	// what an overloaded server, or a busy instance, leaves: a last check that got no answer
	records.graphs.upsert({
		graphId: "agent",
		url: server.url,
		language: "js",
		state: "cant-reach",
	});
	const answer = await checkouts.answer(folder, "run", (context) =>
		runVerb(context, {
			verb: "run",
			args: ["agent"],
			flags: { ok: STAND_IN_OK },
			inputText: "{}",
			folder,
		}),
	);
	expect(answer.text).not.toContain("can't reach");
	expect(answer.text).toContain("agent/r1  success");
	expect(answer.exit).toBe(0);
}, 30_000);

test("a run whose stream is read is waited on, never said unreachable by the watch's last check", async () => {
	const server = serveAgent("agent", { holds: true });
	stops.push(server.stop);
	const folder = scratchFolder();
	const { brief, checkouts, records } = bench(folder).start();
	await brief(undefined, [server.url]);
	records.recordings.start();
	const ask = (verb: "run" | "wait", args: string[], flags = {}) =>
		checkouts.answer(folder, verb, (context) =>
			(verb === "run" ? runVerb : waitVerb)(context, {
				verb,
				args,
				flags: verb === "run" ? { ok: STAND_IN_OK, ...flags } : flags,
				inputText: "{}",
				folder,
			}),
		);
	expect((await ask("run", ["agent"], { background: true })).exit).toBe(3);
	records.graphs.upsert({
		graphId: "agent",
		url: server.url,
		language: "js",
		state: "cant-reach",
	});
	const waited = await ask("wait", ["agent/r1"], { for: "1" });
	expect(waited.text).not.toContain("can't reach");
	expect([3, 4]).toContain(waited.exit);
	expect(waited.next.join()).toContain("gbench wait agent/r1");
	server.release();
	// its end read before the records close
	expect((await ask("wait", ["agent/r1"], { for: "10" })).exit).toBe(0);
}, 30_000);

test("CLI decision 6: run --label X while X runs waits on X, never starting it again; exit 3 names the wait", async () => {
	const server = serveAgent("agent", { holds: true });
	stops.push(server.stop);
	const folder = scratchFolder();
	const { brief, checkouts, records } = bench(folder).start();
	await brief(undefined, [server.url]);
	records.recordings.start();
	const run = (flags: Record<string, string | boolean>) =>
		checkouts.answer(folder, "run", (context) =>
			runVerb(context, {
				verb: "run",
				args: ["agent"],
				flags: { ok: STAND_IN_OK, ...flags },
				inputText: "{}",
				folder,
			}),
		);
	const started = await run({ label: "x", background: true });
	expect(started.exit).toBe(3);
	expect(started.next).toContain("gbench wait agent/x");
	const again = run({ label: "x" });
	await Bun.sleep(500);
	server.release();
	expect(await again).toMatchObject({ kind: "wait", exit: 0 });
	expect(server.runCount()).toBe(1);
	// ended, the label is taken: refused, as ever
	expect((await run({ label: "x" })).exit).toBe(2);
	expect(server.runCount()).toBe(1);
}, 60_000);

test("a run whose stream breaks before its first part, its server answering, says so with the cause, never can't reach", async () => {
	const { createServer } = await import("node:http");
	const server = createServer((request, response) => {
		const path = request.url ?? "";
		// the run's own stream: the connection dropped before any answer
		if (path.endsWith("/runs/stream")) return request.socket.destroy();
		const json = (body: unknown) => {
			response.setHeader("content-type", "application/json");
			response.end(JSON.stringify(body));
		};
		if (path === "/ok") return json({ ok: true });
		if (path === "/info") return json({ langgraph_js_version: "0.0.0" });
		if (path === "/assistants/search")
			return json([{ graph_id: "agent", assistant_id: "a1" }]);
		if (path.startsWith("/assistants/")) return json({});
		if (path === "/threads/search") return json([]);
		return json({ thread_id: "t1", status: "idle", metadata: {}, values: {} });
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	stops.push(() => server.close());
	const { port } = server.address() as { port: number };
	const url = `http://127.0.0.1:${port}`;
	const folder = scratchFolder();
	const { brief, checkouts } = bench(folder).start();
	await brief(undefined, [url]);
	const answer = await checkouts.answer(folder, "run", (context) =>
		runVerb(context, {
			verb: "run",
			args: ["agent"],
			flags: { ok: STAND_IN_OK },
			inputText: "{}",
			folder,
		}),
	);
	expect(answer.text).not.toContain("can't reach");
	expect(answer.text).toContain(
		"agent: the run's stream broke before it said anything (",
	);
	expect(answer.text).toContain(
		"its server answers, so the run may go on there",
	);
	expect(answer.exit).toBe(1);
}, 30_000);

test("a run waited on while its server answers its liveness late ends as it ends, never can't reach", async () => {
	const server = serveAgent("agent", { holds: true });
	stops.push(server.stop);
	const folder = scratchFolder();
	const { brief, checkouts, records } = bench(folder).start();
	await brief(undefined, [server.url]);
	records.recordings.start();
	const ask = (verb: "run" | "wait", args: string[], flags = {}) =>
		checkouts.answer(folder, verb, (context) =>
			(verb === "run" ? runVerb : waitVerb)(context, {
				verb,
				args,
				flags: verb === "run" ? { ok: STAND_IN_OK, ...flags } : flags,
				inputText: "{}",
				folder,
			}),
		);
	expect((await ask("run", ["agent"], { background: true })).exit).toBe(3);
	// the server at work: its /ok answers in 3 s, past every check's bound, for longer than the watch waits
	server.busy(true);
	const waited = ask("wait", ["agent/r1"], { for: "20" });
	await Bun.sleep(10_000);
	expect(records.graphs.list()[0]?.state).toBe("cant-reach");
	server.release();
	const answer = await waited;
	expect(answer.text).not.toContain("can't reach");
	expect(answer.text).toContain("agent/r1  success");
	expect(answer.exit).toBe(0);
	server.busy(false);
}, 40_000);

test("T24b V1-32: show of a graph whose server is down says so in words, never the state's token", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const folder = scratchFolder();
	const { brief, checkouts, records } = bench(folder).start();
	await brief(undefined, [server.url]);
	for (const list of [records.servers, records.graphs] as const)
		for (const row of list.list())
			(list.upsert as (row: object) => void)({ ...row, state: "cant-reach" });
	const shown = await checkouts.answer(folder, "show", (context) =>
		showVerb(context, { verb: "show", args: ["agent"], flags: {}, folder }),
	);
	expect(shown.text).toContain(
		`agent  ${server.url}  js  can't reach its server now`,
	);
	expect(shown.text).not.toContain("cant-reach");
}, 30_000);

test("T15: the brief's first next: is never a paid run: a served graph's first input is shown before any run", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const folder = scratchFolder();
	const { brief, records } = bench(folder).start();
	records.recordings.start();
	const answer = await brief(undefined, [server.url]);
	expect(answer.next[0]).toBe("gbench show agent --input-example");
	expect(answer.next.join()).not.toContain("gbench run");
}, 30_000);
