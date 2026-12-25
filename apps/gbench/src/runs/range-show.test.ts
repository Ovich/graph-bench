// `gbench show '@…'`: the runs of a local day or a part of it, one line each and the totals, or one view over them; cut
// at the newest whole runs, the next line going on from there; and what is no time or no view of one refused.
import { expect, test } from "bun:test";
import { folderWith } from "../calls/capture-fixture-files";
import { localTimeText } from "../lib/local-time";
import type { Records } from "../records";
import { showVerb } from "./run-show";

/** Local noon and on: a day is the reader's own. */
const at = (minute: number, day = 24) =>
	new Date(2026, 11, day, 12, minute).toISOString();

function addRun(
	records: Records,
	graphId: string,
	name: string,
	startedAt: string,
	code: { worktree: string; branch?: string; commit: string } = {
		worktree: "",
		commit: "",
	},
) {
	const run = { graphId, name };
	records.runs.create({
		...run,
		threadId: `t-${name}`,
		runId: `lg-${graphId}-${name}`,
		startedBy: "graph-bench",
		byBench: true,
		...code,
		startedAt,
	});
	records.calls.add(run, {
		kind: "model",
		n: 1,
		node: "think",
		path: ["think"],
		step: 1,
		model: "claude-haiku-5-5",
		context: [
			{ role: "user", parts: [{ type: "text", text: `question ${name}` }] },
		],
		usage: {
			input_tokens: 5_000,
			output_tokens: 20,
			input_token_details: { cache_read: 1_000, cache_creation: 0 },
		},
		sentMs: 100,
		firstContentMs: 150,
		endedMs: 190,
		state: "ended",
		source: "live",
	});
	records.runs.update(run, { status: "success", endedAt: startedAt });
}

interface RangeData {
	runs: { address: string; rows: unknown[]; nothing?: string }[];
	nodes: { path?: string[]; node?: string; cost: number }[];
	totals: { runs: number; calls: number; cost: number };
	cut?: string[];
}
function dayOf(count: number) {
	const { records, folder } = folderWith();
	for (let n = 1; n <= count; n++) addRun(records, "agent", `r${n}`, at(n));
	addRun(records, "writer", "w1", at(0));
	addRun(records, "agent", "old", at(0, 20));
	return async (
		typed: string,
		flags: Record<string, string | boolean> = {},
	) => {
		const answer = await showVerb(
			{
				folder,
				clock: () => new Date(),
				authHeader: undefined,
				records,
			} as never,
			{ args: [typed], flags } as never,
		);
		return { ...answer, data: answer.data as RangeData };
	};
}
const addressesIn = (text: string) =>
	[...text.matchAll(/^ {2}(\S+\/\S+) {2}\w+ {2}2026/gm)].map(
		(found) => found[1],
	);

test("a day, or a part of it, one line per run, oldest first, then the totals; a graph's own", async () => {
	const show = dayOf(3);
	const day = await show("@2026-12-24");
	expect(addressesIn(day.text)).toEqual([
		"writer/w1",
		"agent/r1",
		"agent/r2",
		"agent/r3",
	]);
	expect(day.text.split("\n").at(-1)).toStartWith(
		"@2026-12-24: 4 runs · 4 calls · $",
	);
	expect(day.data.totals).toMatchObject({ runs: 4, calls: 4 });
	expect([day.exit, day.truncated]).toEqual([0, false]);
	// its end is not in it
	const part = await show("@2026-12-24T12:01..12:03");
	expect(addressesIn(part.text)).toEqual(["agent/r1", "agent/r2"]);
	const own = await show("gbench://p/@2026-12-24", { graph: "writer" });
	expect(addressesIn(own.text)).toEqual(["writer/w1"]);
	expect(own.data.nodes.map(({ node }) => node)).toEqual(["think"]);
	const none = await show("@2026-12-22");
	expect(none.data.totals.runs).toBe(0);
	expect(none.next).toEqual(["gbench show '@2026-12-24'"]);
});

test("today and yesterday are local days", async () => {
	const { records, folder } = folderWith();
	const now = new Date();
	const yesterday = new Date(
		now.getFullYear(),
		now.getMonth(),
		now.getDate() - 1,
		23,
		59,
	);
	addRun(records, "agent", "r1", yesterday.toISOString());
	addRun(
		records,
		"agent",
		"r2",
		new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString(),
	);
	for (const [typed, address] of [
		["@yesterday", "agent/r1"],
		["@today", "agent/r2"],
	] as const) {
		const { data } = await showVerb(
			{
				folder,
				clock: () => new Date(),
				authHeader: undefined,
				records,
			} as never,
			{ args: [typed], flags: {} } as never,
		);
		expect((data as RangeData).runs.map((run) => run.address)).toEqual([
			address,
		]);
	}
	expect(localTimeText(yesterday.toISOString())).toEndWith("23:59");
});

test("a view over a time: each run's rows, its nodes, and the totals", async () => {
	const show = dayOf(2);
	const cost = await show("@2026-12-24", { cost: true });
	expect(cost.data.nodes.map(({ path }) => path)).toEqual([
		["think"],
		["think"],
	]);
	const byNode = cost.data.nodes.reduce((sum, node) => sum + node.cost, 0);
	expect(byNode).toBeCloseTo(cost.data.totals.cost, 9);
	expect(cost.text).toContain("  agent/think  2 calls · $");
	const store = await show("@2026-12-24", { store: true });
	expect(store.data.runs.every(({ rows }) => rows.length === 0)).toBe(true);
	expect(store.text.split("\n")[1]).toBe(
		"    no store calls kept: recorded without the store hook",
	);
});

test("what a view could not see is said, never as 0", async () => {
	const show = dayOf(1);
	const heard = await show("@2026-12-24", { client: true });
	expect(heard.text).toContain("its events were not listened to");
	expect(heard.text).not.toContain("0 custom events");
	expect(heard.text).toEndWith(
		"2 runs of which nothing was kept for this view",
	);
	expect(heard.data.runs.map(({ nothing }) => nothing)).toEqual([
		"not-listened",
		"not-listened",
	]);
	expect(heard.data.totals).toMatchObject({ unseen: 2 });
	const { records, folder } = folderWith();
	records.runs.create({
		graphId: "agent",
		name: "app",
		threadId: "t",
		runId: "lg-app",
		startedBy: "another client",
		byBench: false,
		worktree: "",
		commit: "",
		startedAt: at(0),
		input: { topic: "trees" },
	});
	const context = { folder, clock: () => new Date(), records } as never;
	const textOf = async (flags: object) =>
		(await showVerb(context, { args: ["@2026-12-24"], flags } as never)).text;
	const cost = await textOf({ cost: true });
	expect(cost).toContain("1 run without calls kept");
	expect(cost).not.toContain("0 calls");
	const state = await textOf({ state: true });
	expect(state).toContain("what it changed is not known");
	expect(state).toEndWith(
		"1 run with no step kept · 1 run whose end was not kept",
	);
});

test("a long answer keeps the newest whole runs and the totals, and its next line goes on before them", async () => {
	const show = dayOf(40);
	const reached = new Set<string>();
	let typed = "@2026-12-24";
	for (let parts = 0; parts < 10; parts++) {
		const { text, next, data } = await show(typed, { max: "300" });
		const lines = addressesIn(text);
		if (parts === 0) {
			expect(lines.at(-1)).toBe("agent/r40");
			expect(text.split("\n").at(-1)).toContain("41 runs");
			expect(text).toContain("runs, the earlier ones, left out");
			expect(data.cut?.length).toBe(1);
			expect(next).toContain("gbench show '@2026-12-24' --max 1200");
		}
		for (const address of lines) reached.add(address ?? "");
		const before = /'(@2026-12-24T00:00\S+)'/.exec(next[0] ?? "")?.[1];
		if (!before) break;
		typed = before;
	}
	expect(reached.size).toBe(41);
});

test("what is no time, another view beside it, or --graph with no time is refused, with the form", async () => {
	const show = dayOf(1);
	for (const [typed, flags, says] of [
		["@2026-06-31", {}, "no time @2026-06-31"],
		["@2026-12-24T15:30..14:00", {}, "in local time"],
		["@2026-12-24T14:00", {}, "in local time"],
		["@today", { cost: true, cache: true }, "not --cache too"],
		["@today", { node: "think" }, "not --node too"],
		["agent", { graph: "agent" }, "no time agent"],
	] as const) {
		const answer = await show(typed, flags);
		expect([typed, answer.exit]).toEqual([typed, 2]);
		expect(answer.text).toContain(says);
		expect(answer.next[0]).toStartWith("gbench show '@");
	}
});

test("runs of two checkouts come in at once: each line says its branch and commit, those kept before the second one too", async () => {
	const { records, folder } = folderWith();
	const on = (branch: string, sha: string) => ({
		worktree: `C:/wt/${branch}`,
		branch,
		commit: sha.repeat(40),
	});
	const shown = async () =>
		(
			await showVerb(
				{ records, folder } as never,
				{ args: ["@2026-12-24"], flags: {} } as never,
			)
		).text;
	addRun(records, "agent", "r1", at(1), on("dates", "a"));
	expect(await shown()).not.toContain("dates@");
	addRun(records, "agent", "r2", at(1), on("list", "b"));
	const text = await shown();
	expect(text).toContain("agent/r1  dates@aaaaaaa  success");
	expect(text).toContain("agent/r2  list@bbbbbbb  success");
});
