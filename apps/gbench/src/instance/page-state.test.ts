// The poll answered by the page's thread is the machinery's own, field by field (page-apart#D4), and the feed that brings
// a page to ask it: a page opened after hours is told the servers of now, one left open over a bench stopped and started
// again goes on by itself.
import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InstanceState } from "@graph-bench/contracts";
import { holdRunEstimate } from "../cost";
import { setDailyBudget } from "../cost/daily-budget";
import { Discovery } from "../discovery";
import { labVerb } from "../lab";
import { roomOf } from "../lab/send-room";
import { freeLoopbackPort } from "../lib/free-port";
import { scratchRepository } from "../lib/git-fixture";
import { GBENCH_VERSION } from "../lib/version";
import { Records } from "../records";
import { Checkouts } from "./checkouts";
import { pageCliStatusOf } from "./cli-status";
import { serveAgent } from "./fixtures/agent-server";
import { attachedOf, startPortField } from "./menu-servers";
import { stateOf } from "./polled-state.fixture";
import { serveBench } from "./served-bench.fixture";
import type { InstanceContext } from "./verb-routes";

const stops: (() => unknown)[] = [];
afterEach(async () => {
	for (const stop of stops.splice(0).reverse()) await stop();
});

async function until(isSo: () => unknown) {
	const giveUpAt = performance.now() + 15_000;
	while (!(await isSo())) {
		if (performance.now() > giveUpAt) throw new Error("not so within 15 s");
		await Bun.sleep(50);
	}
}

/** A repository of two checkouts, each with a server attached. */
async function twoCheckouts() {
	const { main, worktree } = scratchRepository();
	const home = mkdtempSync(join(tmpdir(), "gbench-page-state-"));
	const served = ["one", "two"].map((name) => {
		const folder = worktree(name);
		writeFileSync(
			join(folder, "langgraph.json"),
			`{"node_version":"22","graphs":{"${name}":"./g.ts:graph"}}`,
		);
		const server = serveAgent(name);
		stops.push(server.stop);
		return { folder, server };
	});
	const open = () => {
		const records = Records.open(main, { home, clock: () => new Date() });
		const page: InstanceContext = {
			folder: main,
			clock: () => new Date(),
			authHeader: undefined,
			records,
			defaultServers: [],
			runningServers: () => Promise.resolve([]),
		};
		const checkouts = new Checkouts(page, () => ({
			stop: () => undefined,
			startAttached: Promise.resolve(),
		}));
		for (const { folder } of served) checkouts.resume(folder);
		return { records, page, checkouts };
	};
	return { served, open };
}

/** The bench of those checkouts, up at `port`: the page's thread before the machinery. */
async function benchUp(
	{
		page,
		checkouts,
	}: ReturnType<Awaited<ReturnType<typeof twoCheckouts>>["open"]>,
	port = freeLoopbackPort(),
) {
	const bench = await serveBench(
		{
			folder: page.folder,
			pagePort: port,
			secret: "s",
			verbContext: page,
			checkouts,
			onStopAsked: () => undefined,
		},
		{ held: 50, bench: 50 },
	);
	const ofPage = async () =>
		(await (
			await fetch(`http://127.0.0.1:${port}/api/state`)
		).json()) as InstanceState;
	return {
		port,
		stop: bench.stop,
		pagesOpen: bench.pagesOpen,
		ofPage,
		/** What the machinery knows itself, worked out on its own records as they stand. */
		ofMachinery: async (): Promise<InstanceState> => {
			await checkouts.checked();
			const state = {
				...stateOf({
					records: page.records,
					attached: attachedOf(checkouts),
					...(await startPortField(checkouts)),
					instance: {
						port,
						startedAt: bench.startedAt,
						version: GBENCH_VERSION,
						...(process.env.GBENCH_BUILD
							? { build: process.env.GBENCH_BUILD }
							: {}),
					},
				}),
				status: pageCliStatusOf(checkouts),
			};
			return JSON.parse(JSON.stringify(state));
		},
	};
}

/** A page's feed, asked again each time it ends, as the page asks it; how many times it was told to look. */
function pageOpen(port: number) {
	const left = new AbortController();
	const told = { times: 0 };
	const follow = async () => {
		while (!left.signal.aborted) {
			try {
				const feed = await fetch(`http://127.0.0.1:${port}/api/live`, {
					signal: left.signal,
				});
				for await (const _ of feed.body as ReadableStream<Uint8Array>)
					told.times++;
			} catch {
				// its bench is gone, or not there yet
			}
			await Bun.sleep(50);
		}
	};
	const followed = follow();
	stops.push(async () => {
		left.abort();
		await followed;
	});
	return told;
}

test("two checkouts, a server up and one gone, a lab sending, a line at work, dollars held: the machinery's answer, field by field", async () => {
	const { served, open } = await twoCheckouts();
	const opened = open();
	const { records, checkouts } = opened;
	stops.push(() => records.close());
	for (const context of checkouts.contexts()) {
		const its = served.find(({ folder }) => folder === context.folder);
		await Discovery.open(context.records, context).attach(
			its?.server.url as string,
			"attach",
		);
	}
	records.runs.create({
		graphId: "one",
		name: "r1",
		runId: "run-1",
		threadId: "t",
		startedBy: "graph-bench",
		byBench: true,
		worktree: served[0]?.folder as string,
		commit: "",
	});
	setDailyBudget(records, 5, "yes", new Date().toISOString());
	stops.push(holdRunEstimate(records, 2).release);
	await labVerb(opened.page, {
		verb: "lab",
		args: [],
		flags: { "from-request": "r.json", as: "tone" },
		folder: opened.page.folder,
		inputText: JSON.stringify({
			model: "claude-haiku-5-5",
			max_tokens: 64,
			messages: [{ role: "user", content: "How many?" }],
		}),
	});
	const sending = roomOf(records).started(
		records,
		{ lab: "tone", variant: "tone", tries: 2, each: null, inRoom: false },
		0,
	);
	stops.push(sending.over);
	records.now.keepLine("", { doing: "v1: 3 of 18", out: [], before: 0 });
	served[1]?.server.stop();
	const [, two] = served;
	const gone = checkouts
		.contexts()
		.find(({ folder }) => folder === two?.folder) as InstanceContext;
	await until(async () => {
		await Discovery.open(gone.records, gone).check(two?.server.url as string);
		return gone.records.servers
			.list()
			.every(({ state }) => state === "cant-reach");
	});

	const bench = await benchUp(opened);
	stops.push(bench.stop);
	pageOpen(bench.port);
	await until(() => bench.pagesOpen() === 1);
	const machinery = await bench.ofMachinery();
	expect(machinery.servers.map(({ state }) => state).sort()).toEqual([
		"cant-reach",
		"up",
	]);
	expect(machinery.servers.every(({ checkout }) => checkout)).toBe(true);
	expect(machinery.activity.length).toBeGreaterThan(0);
	expect(machinery.runs).toHaveLength(1);
	expect(machinery.spending).toBeDefined();
	const page = await bench.ofPage();
	for (const field of new Set([
		...Object.keys(machinery),
		...Object.keys(page),
	]) as Set<keyof InstanceState>)
		expect({ [field]: page[field] }).toEqual({ [field]: machinery[field] });
}, 60_000);

test("a page opened after hours is told by its feed, and reads the servers of now", async () => {
	const { served, open } = await twoCheckouts();
	const opened = open();
	const { records, checkouts } = opened;
	stops.push(() => records.close());
	const [context] = checkouts.contexts() as [InstanceContext];
	const its = served.find(({ folder }) => folder === context.folder);
	const discovery = Discovery.open(context.records, context);
	const url = its?.server.url as string;
	await discovery.attach(url, "attach");
	const bench = await benchUp(opened);
	stops.push(bench.stop);
	const isUp = async () =>
		(await bench.ofPage()).servers.find((server) => server.url === url)?.up;
	expect(await isUp()).toBe(true);
	// no page is open: the server goes, and nobody is told
	its?.server.stop();
	await until(async () => {
		await discovery.check(url);
		return context.records.servers
			.list()
			.every(({ state }) => state === "cant-reach");
	});
	expect(await isUp()).toBe(true);
	const told = pageOpen(bench.port);
	await until(() => told.times > 1);
	expect(await isUp()).toBe(false);
}, 60_000);

test("a page left open over a bench stopped and started again goes on by itself, told of what changed meanwhile", async () => {
	const { open } = await twoCheckouts();
	const first = open();
	const bench = await benchUp(first);
	const told = pageOpen(bench.port);
	await until(() => told.times > 0);
	await bench.stop();
	first.records.activity.add({ kind: "event", act: false, text: "meanwhile" });
	first.records.close();
	const before = told.times;
	const second = open();
	stops.push(() => second.records.close());
	const again = await benchUp(second, bench.port);
	stops.push(again.stop);
	await until(() => told.times > before && again.pagesOpen() === 1);
	expect((await again.ofPage()).activity.map(({ text }) => text)).toContain(
		"meanwhile",
	);
	const heard = told.times;
	second.records.activity.add({ kind: "event", act: false, text: "one more" });
	await until(() => told.times > heard);
}, 60_000);

test("a bench whose servers have not all answered yet: the poll waits for it", async () => {
	const { open } = await twoCheckouts();
	const opened = open();
	const { records, checkouts } = opened;
	stops.push(() => records.close());
	let answered = () => {};
	const checked = spyOn(checkouts, "checked").mockReturnValue(
		new Promise((resolve) => {
			answered = resolve;
		}),
	);
	stops.push(() => checked.mockRestore());
	const bench = await benchUp(opened);
	stops.push(bench.stop);
	const asked = bench.ofPage();
	const first = await Promise.race([asked, Bun.sleep(400).then(() => "waits")]);
	expect(first).toBe("waits");
	answered();
	expect((await asked).project.folder).toBe(records.project.folder);
}, 60_000);

test("two checkouts stopped one right after the other: the open page keeps the last words of the one that was up", async () => {
	const { served, open } = await twoCheckouts();
	const opened = open();
	const { records, checkouts } = opened;
	stops.push(() => records.close());
	for (const context of checkouts.contexts())
		await Discovery.open(context.records, context).attach(
			served.find(({ folder }) => folder === context.folder)?.server
				.url as string,
			"attach",
		);
	const bench = await benchUp(opened);
	stops.push(bench.stop);
	pageOpen(bench.port);
	const [first, last] = served.map(({ folder }) => folder) as [string, string];
	expect(checkouts.leave(first).map(({ folder }) => folder)).toEqual([last]);
	await until(async () => (await bench.ofPage()).servers.length === 1);
	const { servers, status, project } = await bench.ofPage();

	checkouts.leaveAll();
	// looked at again, twice and more, before the bench is gone
	await Bun.sleep(300);
	const left = await bench.ofPage();
	expect({
		servers: left.servers,
		status: left.status,
		project: left.project,
	}).toEqual({ servers, status, project });
}, 60_000);
