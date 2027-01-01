// T93: a run's estimate is held on the cap from its gate until its own cost is in, so two runs started at once can never
// pass the cap together.
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { setDailyBudget } from "../cost/daily-budget";
import { spendingOf, spentToday } from "../cost/reading";
import {
	capGate,
	holdRunEstimate,
	keepHeldNow,
	runEstimateOf,
} from "../cost/spending-cap";
import { shopWith } from "../experiment/shop.fixture";
import { resumeVerb, runVerb } from "./run-verbs";

setDefaultTimeout(20_000);

const sse = (event: string, data: unknown) =>
	`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

let streamsOpen = false;
/** T110: the thread waits before `write`, as an interrupted one does. */
let isInterrupted = false;
/** T117d: the server refuses a run's start. */
let isStartRefused = false;
let streamsAsked = 0;

/** An Agent Server whose runs answer slowly and call nothing: their cost never lands while the test runs. */
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/threads") return Response.json({ thread_id: "t" });
		if (path.endsWith("/state"))
			return Response.json({
				values: {},
				next: isInterrupted ? ["write"] : [],
				tasks: [],
			});
		if (path.endsWith("/runs/stream")) streamsAsked++;
		if (path.endsWith("/runs/stream") && isStartRefused)
			return new Response("no", { status: 500 });
		if (path.endsWith("/runs/stream") && streamsOpen) {
			// a run under way: its stream stays open a while, so its cost is not counted yet
			const opened = new ReadableStream({
				async start(controller) {
					controller.enqueue(
						new TextEncoder().encode(
							sse("metadata", { run_id: crypto.randomUUID() }),
						),
					);
					await Bun.sleep(1500);
					controller.close();
				},
			});
			return new Response(opened, {
				headers: { "content-type": "text/event-stream" },
			});
		}
		if (path.endsWith("/runs/stream")) {
			await Bun.sleep(200);
			return new Response(sse("metadata", { run_id: crypto.randomUUID() }), {
				headers: { "content-type": "text/event-stream" },
			});
		}
		return Response.json({
			thread_id: "t",
			status: isInterrupted ? "interrupted" : "idle",
			metadata: {},
		});
	},
});
afterAll(() => server.stop(true));
const url = `http://127.0.0.1:${server.port}`;

const spent = (records: Parameters<typeof spentToday>[0]) =>
	spentToday(records).total;

test("T93: two runs started at once near the cap: the first goes, the second is refused for the first's held estimate", async () => {
	const { records, context } = shopWith({ dollars: 0 });
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "shop", url, language: "js", state: "up" });
	const { dollars } = runEstimateOf(records, "shop");
	expect(dollars).toBeGreaterThan(0);
	// room for one run and a half more today
	setDailyBudget(
		records,
		spent(records) + dollars * 1.5,
		"one run",
		new Date().toISOString(),
	);
	const run = (label: string) =>
		runVerb(context, {
			verb: "run",
			args: ["shop"],
			flags: { background: true, label },
			folder: context.folder,
			inputText: "{}",
		});
	const [first, second] = await Promise.all([run("one"), run("two")]);
	expect(first.exit).toBe(3);
	expect(second.exit).toBe(2);
	expect(second.text).toContain("held by runs under way");
});

test("T93: a hold goes when released, when its run never came, and when its run's cost is in", async () => {
	const { records } = shopWith({ dollars: 0 });
	setDailyBudget(records, 1, "a dollar", new Date().toISOString());
	const released = holdRunEstimate(records, 0.8);
	expect(records.now.held()).toEqual({ dollars: 0.8 });
	expect(capGate(records, 0.5, "a run")?.refused).toContain(
		"$0.80 held by runs under way",
	);
	released.release();
	expect(records.now.held()).toBeUndefined();
	expect(capGate(records, 0.5, "a run")).toBeUndefined();
	const neverRan = holdRunEstimate(records, 0.8);
	neverRan.toRun(Promise.resolve(undefined));
	await Bun.sleep(0);
	expect(records.now.held()).toBeUndefined();
	expect(capGate(records, 0.5, "a run")).toBeUndefined();
	// r1 ended long ago, its cost in: what it held is let go
	records.runs.update(
		{ graphId: "shop", name: "r1" },
		{ endedAt: "2026-12-19T10:00:00Z" },
	);
	const ended = holdRunEstimate(records, 0.8);
	ended.toRun({ graphId: "shop", name: "r1" });
	expect(records.now.held()).toEqual({ dollars: 0.8 });
	// the watch's tick: its calls priced since, it holds no more
	keepHeldNow(records);
	expect(records.now.held()).toBeUndefined();
	expect(capGate(records, 0.5, "a run")).toBeUndefined();
});

test("T93: a run holds its estimate until its cost is counted at its end: the next one near the cap is refused meanwhile", async () => {
	streamsOpen = true;
	const { records, context } = shopWith({ dollars: 0 });
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "shop", url, language: "js", state: "up" });
	const { dollars } = runEstimateOf(records, "shop");
	expect(dollars).toBeGreaterThan(0);
	setDailyBudget(
		records,
		spent(records) + dollars * 1.5,
		"one run",
		new Date().toISOString(),
	);
	const run = () =>
		runVerb(context, {
			verb: "run",
			args: ["shop"],
			flags: { background: true },
			folder: context.folder,
			inputText: "{}",
		});
	const [first, second] = await Promise.all([run(), run()]);
	expect(first.exit).not.toBe(2);
	expect(second.exit).toBe(2);
	// the first answered, its stream still open: what it holds stays until its cost is counted
	const third = await run();
	expect(third.exit).toBe(2);
	expect(third.text).toContain("held by runs under way");
	await Bun.sleep(2000);
	expect((await run()).exit).not.toBe(2);
	streamsOpen = false;
});

/** The shop's interrupted thread resumed, as typed. */
const resume = (context: ReturnType<typeof shopWith>["context"]) =>
	resumeVerb(context, {
		verb: "resume",
		args: ["shop/thread:t"],
		flags: {},
		folder: context.folder,
	});

test("T110: a resume over the cap is refused, nothing sent; two at once near it: one goes, the other is refused for its hold", async () => {
	isInterrupted = true;
	const { records, context } = shopWith({ dollars: 0 });
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "shop", url, language: "js", state: "up" });
	const { dollars } = runEstimateOf(records, "shop");
	expect(dollars).toBeGreaterThan(0);
	setDailyBudget(
		records,
		spent(records) + dollars / 2,
		"half a run",
		new Date().toISOString(),
	);
	const asked = streamsAsked;
	const over = await resume(context);
	expect(over.exit).toBe(2);
	expect(over.text).toContain("over the project's budget");
	expect(streamsAsked).toBe(asked);
	setDailyBudget(
		records,
		spent(records) + dollars * 1.5,
		"one run",
		new Date().toISOString(),
	);
	const [first, second] = await Promise.all([resume(context), resume(context)]);
	expect([first.exit, second.exit].filter((exit) => exit === 2)).toHaveLength(
		1,
	);
	expect([first, second].find((each) => each.exit === 2)?.text).toContain(
		"held by runs under way",
	);
	isInterrupted = false;
});

test("T110: a graph's first run under a cap holds nothing, no price known: said once, never again", async () => {
	const { records, context } = shopWith({ dollars: 0 });
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "fresh", url, language: "js", state: "up" });
	expect(runEstimateOf(records, "fresh").isFirst).toBe(true);
	setDailyBudget(records, 1, "a dollar", new Date().toISOString());
	const run = () =>
		runVerb(context, {
			verb: "run",
			args: ["fresh"],
			flags: { background: true },
			folder: context.folder,
			inputText: "{}",
		});
	const said =
		"this first run of fresh has no price yet, so the budget can't count it before it runs; it counts it after";
	expect((await run()).text).toContain(said);
	expect((await run()).text).not.toContain(said);
});

test("T117d: a first run that never started leaves the cap's line to the next one, which says it", async () => {
	const { records, context } = shopWith({ dollars: 0 });
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "fresh", url, language: "js", state: "up" });
	setDailyBudget(records, 1, "a dollar", new Date().toISOString());
	const run = () =>
		runVerb(context, {
			verb: "run",
			args: ["fresh"],
			flags: { background: true },
			folder: context.folder,
			inputText: "{}",
		});
	const said =
		"this first run of fresh has no price yet, so the budget can't count it";
	isStartRefused = true;
	const refused = await run();
	isStartRefused = false;
	expect(refused.exit).not.toBe(3);
	expect(refused.text).not.toContain(said);
	expect((await run()).text).toContain(said);
});

test("T117d: resume --ok: a graph's first run with no cap set is refused without the person's words, next the same line with --ok; with them it goes", async () => {
	isInterrupted = true;
	const { records, context } = shopWith({ dollars: 0 });
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "fresh", url, language: "js", state: "up" });
	expect(spendingOf(records)).toBeUndefined();
	const resume = (flags: Record<string, string>) =>
		resumeVerb(context, {
			verb: "resume",
			args: ["fresh/thread:t"],
			flags,
			folder: context.folder,
			command: "gbench resume fresh/thread:t",
		});
	const asked = streamsAsked;
	const refused = await resume({});
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("a first run of fresh has no price yet");
	expect(refused.next[0]).toBe(
		"gbench resume fresh/thread:t --ok '<their words>'",
	);
	expect(streamsAsked).toBe(asked);
	const went = await resume({ ok: "a stand-in, nothing paid" });
	expect(went.exit).not.toBe(2);
	expect(streamsAsked).toBeGreaterThan(asked);
	isInterrupted = false;
});
