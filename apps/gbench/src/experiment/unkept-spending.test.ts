// What is paid with nothing of it kept: a replay that never came back, a run with recording off. Each counts on
// the budget.
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { budgetVerb, spendingOf } from "../cost";
import { purgeVerb } from "../instance/purge-verb";
import { ReplayEnded, type ReplayTarget } from "../replay";
import { replayOnce } from "../replay/replay-once";
import { FolderRuns } from "../runs/folder-runs";
import { runVerb } from "../runs/run-verbs";
import { MODEL, recordConversations, shopWith } from "./shop.fixture";

setDefaultTimeout(20_000);

const sse = (event: string, data: unknown) =>
	`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const metadata = { langgraph_node: "write", ls_model_name: MODEL };
const [started, ended] = [
	["on_chat_model_start", { input: { messages: [] } }],
	[
		"on_chat_model_end",
		{
			output: {
				content: "ok",
				usage_metadata: { input_tokens: 1_000_000, output_tokens: 0 },
			},
		},
	],
].map(([event, data]) =>
	sse("events", {
		event,
		run_id: "call",
		name: "write",
		tags: [],
		metadata,
		data,
	}),
) as [string, string];

/** An Agent Server whose runs call the model once, for a million tokens, then end as told. */
let runsEnd = "";
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/threads") return Response.json({ thread_id: "t" });
		if (path.endsWith("/state"))
			return Response.json({ values: {}, next: ["write"], tasks: [] });
		if (path.endsWith("/runs/stream"))
			return new Response(
				`${sse("metadata", { run_id: "run" })}${started}${ended}${runsEnd}`,
				{ headers: { "content-type": "text/event-stream" } },
			);
		return Response.json({ thread_id: "t", status: "idle", metadata: {} });
	},
});
afterAll(() => server.stop(true));
const url = `http://127.0.0.1:${server.port}`;

test("a replay that never came back says what its calls cost, and why", async () => {
	runsEnd = sse("error", { error: "InternalServerError", message: "500" });
	const failed = await replayOnce(
		{
			version: { name: "v1", commit: "c" },
			connection: { url },
			assistantId: "shop",
			steps: ["write"],
		} as unknown as ReplayTarget,
		{
			name: "r4",
			graph: "shop",
			node: "write",
			asNode: "plan",
			input: {},
		} as never,
		{ id: "exp:1/r4/v1/1", priceOf: () => 0.5 },
	).catch((error) => error);
	expect(failed).toMatchObject({
		spent: 0.5,
		end: { kind: "lost" },
		message:
			"exp:1/r4/v1/1 never came back: a service was down or refused more · InternalServerError: 500",
	});
});

test("a replay's cost counts though it never came back; the others are judged, and the same line sends it again", async () => {
	const shop = shopWith();
	await shop.start();
	const tried = shop.worktree("a", "Monday it comes, thank you");
	let sent = 0;
	shop.ways.onReplay = (id) => {
		if (!id.includes("/r2/v1/")) return;
		sent++;
		throw Object.assign(
			new ReplayEnded(
				{ kind: "lost" },
				`${id} never came back: a service was down`,
			),
			{ spent: 0.5 },
		);
	};
	const spent = () => spendingOf(shop.records)?.spent.experiments ?? 0;
	const [before, cameBack] = [spent(), shop.sent.length];
	shop.context.notes = [];
	const first = await shop.judged(shop.tryIt(tried));
	expect(first.exit).toBe(0);
	expect(sent).toBe(3);
	expect(shop.context.notes.at(-1)).toMatch(
		/^3 replays never came back, not counted: exp:1\/r2\/v1\/\d never came back: a service was down; gbench try v1 --cases 6 sends them again$/,
	);
	// beside the replays that came back, a cent each
	expect(spent() - before).toBeCloseTo(
		sent * 0.5 + (shop.sent.length - cameBack) * 0.01,
	);
	shop.ways.onReplay = undefined as never;
	const sentBefore = shop.sent.length;
	expect((await shop.judged(shop.tryIt(tried))).exit).toBe(0);
	expect(shop.sent).toHaveLength(sentBefore + 3);
});

test("a run with recording off counts on the budget, and the next is held to it", async () => {
	runsEnd = "";
	const { records, context } = shopWith({ dollars: 0.8 });
	records.recordings.stop();
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "shop", url, language: "js", state: "up" });
	const held: Promise<unknown>[] = [];
	const runs = new FolderRuns(records, {
		...context,
		holdFor: (work) => held.push(work),
	});
	const before = records.runs.list({ limit: 100 }).length;
	expect((await runs.start("shop", {}, {})).recorded).toBe(false);
	await Promise.all(held);
	expect(records.runs.list({ limit: 100 })).toHaveLength(before);
	expect(spendingOf(records)?.spent.recordings).toBeCloseTo(0.5);
	const refused = await runVerb(context, {
		verb: "run",
		args: ["shop"],
		flags: { background: true },
		folder: context.folder,
		inputText: "{}",
	});
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain(
		"over the project's budget: a run of shop (priced as its last run gbench started, not kept)",
	);
});

test("recordings purged for their age still count on the budget; everything purged, in the person's words, starts it anew", async () => {
	const { records, context } = shopWith();
	recordConversations(records, 3, { first: 20 });
	records.recordings.stop();
	const spent = () => spendingOf(records)?.spent;
	const before = spent();
	expect(before?.recordings).toBeGreaterThan(0);
	const later = { ...context, clock: () => new Date("2026-12-25T10:00:00Z") };
	const purge = (flags: Record<string, string | boolean>) =>
		purgeVerb(later, { verb: "purge", args: [], flags, folder: "" });
	expect((await purge({ "older-than": "1d" })).text).toContain(
		"removed 1 recording (15 runs, 0 labs)",
	);
	expect(spent()).toEqual(before);
	expect((await purge({ all: true, ok: "delete it all" })).exit).toBe(0);
	expect(spent()?.total).toBe(0);
});

test("T48: a kept call answered with its counts but no cost is priced from the table when the budget is read; one estimated is said so", async () => {
	const shop = shopWith();
	await shop.start();
	const spent = () => spendingOf(shop.records)?.spent.experiments ?? 0;
	const before = spent();
	const usage = (estimated: boolean) => ({
		input: 1_000_000,
		plain: 1_000_000,
		read: 0,
		written: 0,
		output: 0,
		split: "not reported",
		inferenceGeo: null,
		reported: "whole",
		outputFrom: "usage",
		...(estimated ? { estimated: true } : {}),
	});
	const [name = ""] = shop.cases();
	for (const [id, cost, estimated] of [
		["exp:1/kept-unpriced/original/1", null, false],
		["exp:1/kept-estimated/original/1", 0.5, true],
	] as const)
		shop.records.samples.add({
			id,
			caseName: name,
			version: "original",
			commit: "",
			nodes: [],
			sources: {},
			calls: [
				{
					node: "write",
					step: "write",
					model: MODEL,
					usage: usage(estimated),
					cost,
					cache: { read: 0, write: 0 },
				},
			],
			cost: cost ?? 0,
			cache: { read: 0, write: 0 },
			ms: 1,
		});
	// the estimated one's $0.50, and the unpriced one's million input tokens at the table's price: counted once only
	const repriced = spent() - before;
	expect(repriced).toBeGreaterThan(0.5);
	expect(spent() - before).toBeCloseTo(repriced);
	expect(
		shop.records.samples.get("exp:1/kept-unpriced/original/1")?.calls[0]?.cost,
	).not.toBeNull();
	const budget = await budgetVerb(shop.context, {
		verb: "budget",
		args: [],
	} as never);
	expect(budget.text).toContain(
		"($0.50 estimated: calls answered without token counts)",
	);
	expect(budget.text).not.toContain("never answered");
});

test("T53: a call the API refused (no usage) is said once in the budget: not billed, $0", async () => {
	const shop = shopWith();
	await shop.start();
	const before = spendingOf(shop.records)?.spent.experiments ?? 0;
	const [name = ""] = shop.cases();
	shop.records.samples.add({
		id: "exp:1/refused/original/1",
		caseName: name,
		version: "original",
		commit: "",
		nodes: [],
		sources: {},
		calls: [
			{
				node: "write",
				step: "write",
				model: MODEL,
				usage: null,
				cost: 0,
				cache: { read: 0, write: 0 },
			},
		],
		cost: 0,
		cache: { read: 0, write: 0 },
		ms: 1,
	} as never);
	expect(spendingOf(shop.records)?.spent.experiments).toBe(before);
	const budget = await budgetVerb(shop.context, {
		verb: "budget",
		args: [],
	} as never);
	expect(
		budget.text.split(
			"1 call never answered, refused by the API or the run cut: not billed",
		),
	).toHaveLength(2);
	expect(budget.text).not.toContain("estimated");
});
