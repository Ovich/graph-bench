// T126: the page's status is the CLI's own: for each fact both say, the value the page renders from `/api/state`'s
// `status` is the line bare `gbench` prints: recording, capture, servers and their graphs. A new disagreement adds a row here.
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pythonStoreGapOf } from "@graph-bench/contracts";
import { captureHookPaths } from "../capture";
import { Discovery } from "../discovery";
import { doctor, doctorText } from "../doctor";
import { Recording } from "../recording";
import { Records } from "../records";
import { Checkouts } from "./checkouts";
import { pageCliStatusOf, polledCliStatusOf } from "./cli-status";
import { serveAgent } from "./fixtures/agent-server";
import { stateOf } from "./read-api";
import { startServerWatch } from "./server-watch";
import {
	both,
	contextAt,
	folderWith,
	parity,
	stopAll,
	stops,
} from "./status-parity.fixture";
import { type InstanceContext, verbRoutes } from "./verb-routes";

afterEach(stopAll);

test("T126 parity: recording, store capture, each server's state and capture, as bare gbench says them", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	const off = await both(context, [server.url]);
	parity(off.lines, "recording off", off.status.recording);
	parity(off.lines, "store capture", off.status.storeCapture);
	const words = off.status.servers[server.url];
	parity(off.lines, "server state", words?.state);
	parity(off.lines, "server capture", words?.capture);
	await verbRoutes.record(context, {
		verb: "record",
		args: ["on"],
		flags: { ok: "yes, record" },
		folder: context.folder,
	});
	const on = await both(context);
	expect(on.status.recording).toBe(Recording.briefLine(context.records));
	expect(on.status.recording).toContain("by 'yes, record'");
	parity(on.lines, "recording on", on.status.recording);
	server.stop();
	const gone = await both(context);
	parity(gone.lines, "server gone", gone.status.servers[server.url]?.state);
	// IS-3: down, what it served when last seen, never "not served now"
	expect(gone.status.servers[server.url]?.notServed).toBeUndefined();
	parity(
		gone.lines,
		"last seen serving",
		gone.status.servers[server.url]?.lastSeen,
	);
	// nor the graph ids that line would name (IS-3 with next's notServedGraphs field)
	expect(gone.status.servers[server.url]?.notServedGraphs).toBeUndefined();
}, 30_000);

test("V4-7 parity: off after a recording, the page's line under the switch is the brief's, the recording kept named", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	await verbRoutes.record(context, {
		verb: "record",
		args: ["on"],
		flags: { ok: "yes, record" },
		folder: context.folder,
	});
	await verbRoutes.record(context, {
		verb: "record",
		args: ["off"],
		folder: context.folder,
		flags: {},
	});
	const off = await both(context, [server.url]);
	expect(off.status.recording).toMatch(/^recording: off · rec \d+ kept 0 runs/);
	parity(off.lines, "recording off, rec kept", off.status.recording);
});

test("T126 parity: an app project with no run says the brief's app project line", async () => {
	const context = contextAt(folderWith());
	const { lines, status } = await both(context);
	parity(lines, "app project", status.appProject);
});

test("T132 parity: store capture with a gbench record app and with a hooked server: on in bare gbench, the page and doctor alike", async () => {
	const saved = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-parity-home-"));
	const app = Bun.spawn(["bun", "-e", "setInterval(() => {}, 1000)"], {
		windowsHide: true,
	});
	stops.push(() => app.kill());
	try {
		const context = contextAt(
			folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
		);
		const loaded = (build: string) => {
			const folder = join(
				process.env.GBENCH_HOME as string,
				"capture",
				build,
				"loaded",
			);
			mkdirSync(folder, { recursive: true });
			return folder;
		};
		const off = await both(context);
		parity(off.lines, "store capture, nothing hooked", off.status.storeCapture);
		expect(off.status.storeCapture).toStartWith("store capture: off");
		// an app a gbench record runs, on an older build's hook: its load mark names this project's capture folder
		writeFileSync(
			join(loaded("0.0.1-0123456789ab"), String(app.pid)),
			`${process.pid} ${Date.now()} ${context.records.project.captureFolder}`,
		);
		const withApp = await both(context);
		expect(withApp.status.storeCapture).toBe("store capture: on");
		parity(
			withApp.lines,
			"store capture, a record's app",
			withApp.status.storeCapture,
		);
		expect(withApp.status.recording).not.toContain("(no hooked app running)");
		// doctor reads the records' home the context opened, the same capture folder
		const home = dirname(
			dirname(dirname(context.records.project.recordsFolder)),
		);
		expect(doctorText(await doctor(context.folder, { home }))).toContain(
			"store capture: on",
		);
		// the app ended; a server here loading the hook (this process, on another build's hook) holds it on
		app.kill();
		await app.exited;
		const server = serveAgent("agent");
		stops.push(server.stop);
		writeFileSync(join(loaded("0.0.2-0123456789ab"), String(process.pid)), "");
		const withServer = await both(context, [server.url]);
		expect(withServer.status.storeCapture).toBe("store capture: on");
		parity(
			withServer.lines,
			"store capture, a hooked server",
			withServer.status.storeCapture,
		);
	} finally {
		if (saved === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = saved;
	}
}, 60_000);

test("V3-9 parity: a server on a 0.2.x hook is named with one restart line in bare gbench, the page and doctor alike", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	// this process as the server's, hooked by 0.2.2: its load line names no hook version, and it called the graph
	const captureFolder = context.records.project.captureFolder;
	mkdirSync(captureFolder, { recursive: true });
	const line = (fields: object) =>
		`${JSON.stringify({ t: Date.now(), pid: process.pid, ...fields })}\n`;
	writeFileSync(
		join(captureFolder, `${process.pid}.jsonl`),
		line({
			type: "status",
			phase: "load",
			runtime: "node v24.0.0",
			cwd: context.folder,
			dispatcher: true,
		}) + line({ type: "start", id: "c1", assistant_id: "a1" }),
	);
	const { lines, status } = await both(context, [server.url]);
	const words = status.servers[server.url]?.capture;
	parity(lines, "server capture, a 0.2.x hook", words);
	expect(words).toContain("a hook from an older build: restart the server: ");
	expect(words).toContain(`--port ${new URL(server.url).port}`);
	// the 0.2.x hook has no store capture: never said on beside it
	parity(lines, "store capture, a 0.2.x hook", status.storeCapture);
	expect(status.storeCapture).not.toStartWith("store capture: on");
	const home = dirname(dirname(dirname(context.records.project.recordsFolder)));
	const said = doctorText(await doctor(context.folder, { home }));
	expect(said).toContain(words as string);
	expect(said).not.toContain("store capture: on");
	expect(said).not.toContain("gbench record gbench record");
	expect(said.match(/restart the server/g)?.length).toBe(1);
}, 30_000);

test("V2-3 parity: the page's status, read as /api/state reads it through the checkouts, says a hooked server's capture as bare gbench does", async () => {
	const saved = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-parity-home-"));
	try {
		const page = contextAt(
			folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
		);
		const checkouts: Checkouts = new Checkouts(page, (context, isFirst) =>
			startServerWatch(context, undefined, {
				attaches: true,
				defaults: () => !checkouts.several(),
				isFirst,
			}),
		);
		// left before the records close
		stops.unshift(() => checkouts.leaveAll());
		checkouts.resume(page.folder);
		const server = serveAgent("agent");
		stops.push(server.stop);
		// this process serves it, on a build's hook: its load mark
		const loaded = join(
			process.env.GBENCH_HOME as string,
			"capture",
			"0.0.2-0123456789ab",
			"loaded",
		);
		mkdirSync(loaded, { recursive: true });
		writeFileSync(join(loaded, String(process.pid)), "");
		const brief = await checkouts.answer(page.folder, "brief", (context) =>
			verbRoutes.brief(context, {
				verb: "brief",
				args: [server.url],
				flags: {},
				folder: page.folder,
			}),
		);
		const said = pageCliStatusOf(checkouts).servers[server.url];
		expect(said?.capture).toStartWith("capture on");
		parity(
			brief.text.split("\n"),
			"a hooked server's capture row",
			said?.capture,
		);
		parity(brief.text.split("\n"), "its state", said?.state);
	} finally {
		if (saved === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = saved;
	}
}, 60_000);

test("round 2: the switch and its line never disagree for a poll: a switch turned since the last read reads again", async () => {
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	const at = Date.now();
	expect(polledCliStatusOf(context, () => [], at).recording).toStartWith(
		"recording: off",
	);
	await verbRoutes.record(context, {
		verb: "record",
		args: ["on"],
		flags: { ok: "yes, record" },
		folder: context.folder,
	});
	expect(polledCliStatusOf(context, () => [], at + 100).recording).toBe(
		Recording.briefLine(context.records),
	);
});

test("round 2 e2e: an app project with a server attached is said as bare gbench says it: no app project line", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(folderWith());
	const { lines, status } = await both(context, [server.url]);
	expect(lines.some((line) => line.startsWith("app project:"))).toBe(false);
	expect(status.appProject).toBeUndefined();
});

test("SH3-4 parity: a graph's mark after an instance restart, its server kept: down while it was not reached, cleared once attached again up, as bare gbench says it up", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	await both(context, [server.url]);
	const { records } = context;
	// the restarted instance's first look did not reach it: its graphs marked down, as the watch marks them
	records.graphs.upsert({
		graphId: "agent",
		url: server.url,
		language: "js",
		state: "cant-reach",
	});
	records.servers.upsert({
		url: server.url,
		language: "js",
		state: "cant-reach",
	});
	records.activity.add({
		kind: "event",
		act: false,
		graphId: "agent",
		text: `can't reach ${server.url}`,
		mark: "down",
	});
	// it answers again and is attached again (the restart's own attach)
	await Discovery.open(records, context).attach(server.url, "attach");
	const brief = await both(context);
	parity(brief.lines, "its server up", brief.status.servers[server.url]?.state);
	const lastMark = records.activity
		.tail(50)
		.filter((row) => row.graphId === "agent" && row.mark !== undefined)
		.at(-1)?.mark;
	// the page's mark is the newest row's that sets one: none left down
	expect(lastMark).not.toBe("down");
}, 30_000);

test("SH3-4 parity: a restarted bench whose server stayed up clears its graphs' down marks at its first look, never a failed run's", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(
		folderWith(
			'{"node_version":"22","graphs":{"agent":"./g.ts:graph","other":"./o.ts:graph"}}',
		),
	);
	const { records } = context;
	// what the bench before left: the server and its graphs recorded up, a down mark from the moment it missed it, and
	// another graph's failed run
	records.servers.upsert({ url: server.url, language: "js", state: "up" });
	for (const graphId of ["agent", "other"])
		records.graphs.upsert({
			graphId,
			url: server.url,
			language: "js",
			state: "up",
		});
	records.activity.add({
		kind: "event",
		act: false,
		graphId: "agent",
		text: `can't reach ${server.url}: stopped, moved, or (JS) one graph failed to import; see its console · if it does not come back on its own, ask your agent to start it again`,
		mark: "down",
	});
	records.activity.add({
		kind: "event",
		act: false,
		graphId: "other",
		text: "run other/r2 failed: RuntimeError",
		mark: "down",
	});
	// this bench's first look at it: up
	await Discovery.open(records, context).viewNow();
	const markOf = (graphId: string) =>
		records.activity
			.tail(50)
			.filter((row) => row.graphId === graphId && row.mark !== undefined)
			.at(-1)?.mark;
	expect(markOf("agent")).not.toBe("down");
	expect(markOf("other")).toBe("down");
	const { lines, status } = await both(context);
	parity(lines, "its server up", status.servers[server.url]?.state);
}, 30_000);

test("SH3-4 after an upgrade: a down mark left in an older build's wording, or carrying markCause server-silent in any wording, is cleared at the first look", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const graphIds = ["older", "earlier", "caused", "failed"];
	const context = contextAt(
		folderWith(
			`{"node_version":"22","graphs":{${graphIds.map((id) => `"${id}":"./${id}.ts:graph"`).join(",")}}}`,
		),
	);
	const { records } = context;
	records.servers.upsert({ url: server.url, language: "js", state: "up" });
	for (const graphId of graphIds)
		records.graphs.upsert({
			graphId,
			url: server.url,
			language: "js",
			state: "up",
		});
	const leftBefore = [
		// 0.2.x's words, written before V3-13 gave a cause
		{ graphId: "older", text: `can't reach ${server.url}` },
		// this batch's earlier words
		{
			graphId: "earlier",
			text: `${server.url} not back · if it does not come back on its own, ask your agent to start it again`,
		},
		// a cause, in words no build of this one says
		{
			graphId: "caused",
			text: `${server.url} gone quiet`,
			markCause: "server-silent" as const,
		},
		{ graphId: "failed", text: "run failed/r1 failed: RuntimeError" },
	];
	for (const row of leftBefore)
		records.activity.add({ kind: "event", act: false, mark: "down", ...row });
	await Discovery.open(records, context).viewNow();
	const markOf = (graphId: string) =>
		records.activity
			.tail(50)
			.filter((row) => row.graphId === graphId && row.mark !== undefined)
			.at(-1)?.mark;
	expect(graphIds.map((id) => [id, markOf(id)])).toEqual([
		["older", null],
		["earlier", null],
		["caused", null],
		["failed", "down"],
	]);
}, 30_000);

test("SH3-13 parity: a hooked server with no capture file yet, its capture line one in bare gbench, doctor and the page's header (/api/state)", async () => {
	const saved = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-parity-home-"));
	try {
		const context = contextAt(
			folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
		);
		const server = serveAgent("agent");
		stops.push(server.stop);
		// this process serves it, on a build's hook: its load mark, and no graph call in its process yet
		const loaded = join(
			process.env.GBENCH_HOME as string,
			"capture",
			"0.0.2-0123456789ab",
			"loaded",
		);
		mkdirSync(loaded, { recursive: true });
		writeFileSync(join(loaded, String(process.pid)), "");
		const { lines, status } = await both(context, [server.url]);
		const { captureStatusWordsOf } = (await import(
			join(
				import.meta.dir,
				"..",
				"..",
				"..",
				"page",
				"src",
				"shell",
				"server-status-words.ts",
			)
		)) as {
			captureStatusWordsOf: (server: {
				capture?: string;
			}) => string | undefined;
		};
		// the page's header reads /api/state's server fields: a hooked server with no capture file yet, as the brief reads it
		const served = stateOf({
			records: context.records,
			discovery: Discovery.open(context.records, context),
			instance: { port: 0, startedAt: "", version: "" },
		}).servers.find((each) => each.url === server.url);
		expect(served?.capture).toBe("loaded");
		const page = captureStatusWordsOf(served ?? {});
		const cli = status.servers[server.url]?.capture;
		expect(cli).toStartWith(page as string);
		parity(lines, "a hooked server's capture line", cli);
		const home = dirname(
			dirname(dirname(context.records.project.recordsFolder)),
		);
		const told = doctorText(await doctor(context.folder, { home }));
		expect(told).toContain(page as string);
		for (const said of [cli, told, page])
			expect(said).not.toContain("no graph call yet");
	} finally {
		if (saved === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = saved;
	}
}, 60_000);

test("V3-1 parity: a graph up whose last run failed, its mark said 'last run failed' on the page, its server up as the CLI's show says", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	const { records } = context;
	// attached by bare gbench, as the walk did
	await both(context, [server.url]);
	// its last run ended in error: the mark its end leaves (see-graph#D28)
	records.runs.create({
		graphId: "agent",
		name: "r1",
		threadId: "t1",
		runId: "r1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		status: "error",
		startedAt: new Date().toISOString(),
	});
	records.activity.add({
		kind: "event",
		act: false,
		graphId: "agent",
		text: "run agent/r1 failed: RuntimeError",
		mark: "down",
	});
	const mark = records.activity
		.tail(50)
		.filter((row) => row.graphId === "agent" && row.mark !== undefined)
		.at(-1)?.mark;
	expect(mark).toBe("down");
	const { graphMarkWordsOf, notServedGraphsOf } = (await import(
		join(
			import.meta.dir,
			"..",
			"..",
			"..",
			"page",
			"src",
			"shell",
			"graph-mark-words.ts",
		)
	)) as {
		graphMarkWordsOf: (
			mark: string,
			graph: { name: string; state?: string },
			notServed: Set<string>,
		) => string;
		notServedGraphsOf: (state: unknown) => Set<string>;
	};
	const { lines, status } = await both(context);
	const state = {
		...stateOf({
			records,
			discovery: Discovery.open(records, context),
			instance: { port: 0, startedAt: "", version: "" },
		}),
		status,
	};
	const graph = state.servers
		.flatMap((each) => each.graphs)
		.find((each) => each.graph_id === "agent");
	expect(graph?.state).toBe("up");
	const page = graphMarkWordsOf(
		mark as string,
		graph ?? { name: "agent" },
		notServedGraphsOf(state),
	);
	expect(page).toBe("last run failed");
	expect(page).not.toContain("down");
	parity(lines, "its server up", status.servers[server.url]?.state);
	const shown = (
		await verbRoutes.show(context, {
			verb: "show",
			args: ["agent"],
			flags: {},
			folder: context.folder,
		})
	).text;
	expect(shown.split("\n")[0]).toMatch(/\bup$/);
}, 30_000);

test("V3-3 parity: a server that flapped, a check answered after another marked it down: bare gbench, the records doctor and the page read, and the graph's mark agree it is up", async () => {
	const agent = serveAgent("agent");
	stops.push(agent.stop);
	// the agent server behind a door that answers /ok as the flap did: once late, three times failing, then at once
	let oks: number | undefined;
	const door = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(request) {
			const { pathname, search } = new URL(request.url);
			if (pathname === "/ok" && oks !== undefined) {
				oks += 1;
				if (oks === 1) await Bun.sleep(600);
				else if (oks <= 4) return new Response("down", { status: 500 });
			}
			return fetch(`${agent.url}${pathname}${search}`, {
				method: request.method,
				headers: request.headers,
				body: request.method === "GET" ? undefined : await request.text(),
			});
		},
	});
	stops.push(() => door.stop(true));
	const url = `http://127.0.0.1:${door.port}`;
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	const { records } = context;
	await both(context, [url]);
	const discovery = Discovery.open(records, context);
	oks = 0;
	// the watch's check, sent first and answered last; briefs' sent after it find the server failing, then down
	const watched = discovery.check(url);
	await Bun.sleep(50);
	for (const _ of [1, 2, 3])
		await discovery.check(url, Number.MAX_SAFE_INTEGER);
	expect(records.servers.list().find((row) => row.url === url)?.state).toBe(
		"unhealthy",
	);
	await watched;
	const { lines, status } = await both(context);
	parity(lines, "its server up", status.servers[url]?.state);
	// what doctor reads as "the running bench says", and the page's server, from the same records
	expect(records.servers.list().find((row) => row.url === url)?.state).toBe(
		"up",
	);
	const served = stateOf({
		records,
		discovery,
		instance: { port: 0, startedAt: "", version: "" },
	}).servers.find((each) => each.url === url);
	expect(served?.up).toBe(true);
	const mark = records.activity
		.tail(50)
		.filter((row) => row.graphId === "agent" && row.mark !== undefined)
		.at(-1)?.mark;
	expect(mark).not.toBe("down");
}, 30_000);

test("V3-13 parity: a graph with runs whose server stopped answering: its mark says the server's silence on the page, never 'last run failed', as the CLI says its server is not up", async () => {
	const agent = serveAgent("agent");
	stops.push(agent.stop);
	// the agent server behind a door whose /ok fails once told to, as a server busy restarting
	let failing = false;
	const door = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(request) {
			const { pathname, search } = new URL(request.url);
			if (pathname === "/ok" && failing)
				return new Response("down", { status: 500 });
			return fetch(`${agent.url}${pathname}${search}`, {
				method: request.method,
				headers: request.headers,
				body: request.method === "GET" ? undefined : await request.text(),
			});
		},
	});
	stops.push(() => door.stop(true));
	const url = `http://127.0.0.1:${door.port}`;
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	const { records } = context;
	await both(context, [url]);
	records.runs.create({
		graphId: "agent",
		name: "r1",
		threadId: "t1",
		runId: "r1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		status: "success",
		startedAt: new Date().toISOString(),
	});
	const discovery = Discovery.open(records, context);
	failing = true;
	for (const _ of [1, 2, 3])
		await discovery.check(url, Number.MAX_SAFE_INTEGER);
	const marked = records.activity
		.tail(50)
		.filter((row) => row.graphId === "agent" && row.mark !== undefined)
		.at(-1);
	expect(marked).toMatchObject({ mark: "down", markCause: "server-silent" });
	const { lines, status } = await both(context);
	const cli = status.servers[url]?.state;
	expect(cli).not.toMatch(/\bup$/);
	parity(lines, "its server not up", cli);
	const { graphMarkWordsOf, notServedGraphsOf } = (await import(
		join(
			import.meta.dir,
			"..",
			"..",
			"..",
			"page",
			"src",
			"shell",
			"graph-mark-words.ts",
		)
	)) as {
		graphMarkWordsOf: (
			mark: string,
			graph: { name: string; state?: string; runCount?: number },
			notServed: Set<string>,
			markCause?: string,
		) => string;
		notServedGraphsOf: (state: unknown) => Set<string>;
	};
	const state = {
		...stateOf({
			records,
			discovery,
			instance: { port: 0, startedAt: "", version: "" },
		}),
		status,
	};
	const graph = state.servers
		.flatMap((each) => each.graphs)
		.find((each) => each.graph_id === "agent");
	// as read now, and as a page still holding the state it read before the silence (its poll backing off)
	for (const read of [graph, { ...graph, state: "up", runCount: 1 }]) {
		const page = graphMarkWordsOf(
			marked?.mark as string,
			{ name: "agent", ...read },
			notServedGraphsOf(state),
			marked?.markCause,
		);
		expect(page).not.toContain("failed");
		expect(["not served now", "its server did not answer"]).toContain(page);
	}
}, 30_000);

test("V3-2c parity: a server set for capture on this build's hook whose process never loaded it, said alike in bare gbench, doctor and the page's header (/api/state), never 'capture on'", async () => {
	const saved = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-parity-home-"));
	try {
		const folder = folderWith(
			'{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}',
		);
		const context = contextAt(folder);
		// the env file names a marking build's hook; this process serves the server and left no load mark
		const hookFile = join(
			process.env.GBENCH_HOME as string,
			"capture",
			"0.0.2-0123456789ab",
			"node",
			"capture.mjs",
		).replaceAll("\\", "/");
		writeFileSync(
			join(folder, ".env"),
			`NODE_OPTIONS=--import "file:///${hookFile}"\nGBENCH_CAPTURE_DIR=${context.records.project.captureFolder}\n`,
		);
		const server = serveAgent("agent");
		stops.push(server.stop);
		const { lines, status } = await both(context, [server.url]);
		const { captureStatusWordsOf } = (await import(
			join(
				import.meta.dir,
				"..",
				"..",
				"..",
				"page",
				"src",
				"shell",
				"server-status-words.ts",
			)
		)) as {
			captureStatusWordsOf: (server: {
				capture?: string;
			}) => string | undefined;
		};
		const served = stateOf({
			records: context.records,
			discovery: Discovery.open(context.records, context),
			instance: { port: 0, startedAt: "", version: "" },
		}).servers.find((each) => each.url === server.url);
		expect(served?.capture).toBe("not-loaded");
		const page = captureStatusWordsOf(served ?? {});
		const cli = status.servers[server.url]?.capture;
		expect(cli).toStartWith(page as string);
		parity(lines, "a server that never loaded the hook", cli);
		const home = dirname(
			dirname(dirname(context.records.project.recordsFolder)),
		);
		const told = doctorText(await doctor(context.folder, { home }));
		expect(told).toContain(page as string);
		expect(page).toBe(
			"capture set, but this server never loaded the hook: restart it with the hook's variables set",
		);
		for (const said of [cli, told, page])
			expect(said).not.toContain("capture on · no graph call");
	} finally {
		if (saved === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = saved;
	}
}, 60_000);

test("V3-4 parity: a hooked server's capture line names its hook's build alike in bare gbench, the page's status and doctor", async () => {
	const saved = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-parity-home-"));
	try {
		const context = contextAt(
			folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
		);
		// the server is this process's: it carries this build's hook load mark, as a hooked server's does
		const loaded = join(
			dirname(dirname(captureHookPaths().nodeHook)),
			"loaded",
		);
		mkdirSync(loaded, { recursive: true });
		writeFileSync(join(loaded, String(process.pid)), "");
		const server = serveAgent("agent");
		stops.push(server.stop);
		const { lines, status } = await both(context, [server.url]);
		const cli = status.servers[server.url]?.capture;
		expect(cli).toEndWith(" · this build");
		parity(lines, "a hooked server's capture", cli);
		const home = dirname(
			dirname(dirname(context.records.project.recordsFolder)),
		);
		const told = doctorText(await doctor(context.folder, { home }));
		expect(told.split("\n").map((line) => line.trim())).toContain(
			cli as string,
		);
	} finally {
		if (saved === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = saved;
	}
}, 60_000);

test("V3-6 parity: a Python project's store capture line says the store hook's gap alike in bare gbench's header, the page's status and doctor", async () => {
	const context = contextAt(
		folderWith(
			'{"python_version":"3.11","graphs":{"agent_py":"./agent.py:graph"}}',
		),
	);
	const gap = pythonStoreGapOf(["agent_py"]);
	const { lines, status } = await both(context);
	expect(lines[0]).toEndWith(` · ${gap}`);
	expect(lines[0]).toEndWith(status.storeCapture);
	const home = dirname(dirname(dirname(context.records.project.recordsFolder)));
	const told = doctorText(await doctor(context.folder, { home }));
	expect(told.split("\n")).toContain(status.storeCapture);
}, 30_000);

test("F-status: bare gbench exits 5 while an attached server can't be reached, as doctor does, and offers doctor, never a re-attach of it", async () => {
	const server = serveAgent("agent");
	const folder = folderWith(
		'{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}',
	);
	const first = contextAt(folder);
	const home = dirname(dirname(dirname(first.records.project.recordsFolder)));
	const brief = (context: InstanceContext, args: string[] = []) =>
		verbRoutes.brief(context, {
			verb: "brief",
			args,
			flags: {},
			folder,
		});
	expect((await brief(first, [server.url])).exit).toBe(0);
	server.stop();
	first.records.close();
	// a bench started since: no answer of it remembered, so it is said can't reach, not reloading
	const records = Records.open(folder, { home, clock: () => new Date() });
	stops.push(() => records.close());
	const down = await brief({ ...first, records });
	expect(down.exit).toBe(5);
	expect(down.next).not.toContain(`gbench attach ${server.url}`);
	expect(down.next).toContain(`gbench doctor --url ${server.url}`);
	expect((await doctor(folder, { home })).anyServerDown).toBe(true);
}, 30_000);
