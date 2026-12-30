// The project's spending cap (node-replay#D17): set in the person's words, standing until raised, counting from the
// first cap; a $0 send always goes, a paid one needs a cap and room under it.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { leftText } from "../experiment/verdict";
import { moneyText } from "../lib/money-text";
import { Records } from "../records";
import { setupOf } from "../records/recorded-fixture";
import { budgetVerb } from "./budget-verb";
import {
	CAP_LINE,
	capGate,
	countUnkept,
	runEstimateOf,
	spendingOf,
	unpricedModelsOf,
} from "./spending-cap";

function bench() {
	const home = mkdtempSync(join(tmpdir(), "gbench-cap-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	const context = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
	};
	const budget = (args: string[], ok?: string) =>
		budgetVerb(context, {
			verb: "budget",
			args,
			flags: ok ? { ok } : {},
			folder,
		});
	return { records, budget };
}

test("no cap: a paid send refused with the line that sets one; a $0 send goes; budget alone says none is set", async () => {
	const { records, budget } = bench();
	const refused = capGate(records, 0.02, "a run");
	expect(refused?.exit).toBe(EXIT.refused);
	expect(refused?.refused).toStartWith("no budget set: a run (est. $0.020)");
	expect(refused?.next).toEqual([CAP_LINE]);
	expect(capGate(records, 0, "a $0 sample")).toBeUndefined();
	expect(capGate(records, null, "an unpriced send")?.refused).toContain(
		"no price known",
	);
	expect((await budget([])).text).toStartWith("no budget set");
});

test("C3 #15: budget with no cap says plainly what goes free, never 'its asks, go'", async () => {
	const { budget } = bench();
	const { text } = await budget([]);
	expect(text).not.toContain("its asks, go");
	expect(text).toContain(
		"free meanwhile: a lab's first 3 samples of its original context, and questions asked of a try (gbench resend --ask)",
	);
});

test("a cap is dollars in the person's words; $0 refuses every priced send, a $0 one goes; over what is left refused", async () => {
	const { records, budget } = bench();
	expect((await budget(["5"])).exit).toBe(EXIT.refused);
	expect((await budget(["lots"], "yes")).exit).toBe(EXIT.refused);
	const zero = await budget(["$0"], "nothing paid yet");
	expect(zero.exit).toBe(EXIT.done);
	expect(zero.text).toContain("budget $0.00 · spent $0.00 · left $0.00");
	expect(capGate(records, 0.01, "a round")?.refused).toContain(
		"over the project's budget",
	);
	expect(capGate(records, 0, "a $0 round")).toBeUndefined();
	expect(capGate(records, null, "an unpriced send")).toBeDefined();
	await budget(["0.05"], "five cents");
	expect(capGate(records, 0.05, "a round")).toBeUndefined();
	const over = capGate(records, 0.06, "a round");
	expect(over?.refused).toContain(
		"passes the $0.050 budget, which only the person raises, to $0.06 for this; nothing sent",
	);
	expect(over?.next).toEqual(["gbench budget 0.06 --ok '<their words>'"]);
});

test("spent counts from the first cap, kept when it is raised, split by where it went", async () => {
	const { records, budget } = bench();
	await budget(["1"], "a dollar");
	const first = spendingOf(records);
	await Bun.sleep(5);
	await budget(["2"], "two now");
	const raised = spendingOf(records);
	expect(raised?.cap).toMatchObject({
		dollars: 2,
		ok: "two now",
		since: first?.cap.since,
	});
	expect(raised?.spent).toEqual({
		total: 0,
		experiments: 0,
		labs: 0,
		recordings: 0,
	});
	expect(raised?.left).toBe(2);
});

test("replays kept before the budget was set are in no count of it, and said beside it: the experiment's own cost holds them", async () => {
	const { records, budget } = bench();
	const replayed = async (n: number, cost: number) => {
		await Bun.sleep(5);
		records.samples.add({
			id: `exp:1/r1/original/${n}`,
			caseName: "r1",
			version: "original",
			commit: "",
			nodes: [],
			sources: {},
			calls: [],
			cost,
			cache: { read: 0, write: 0 },
			ms: 1,
		});
		await Bun.sleep(5);
	};
	await replayed(1, 0.25);
	await budget(["2"], "two");
	await replayed(2, 0.5);
	expect(spendingOf(records)).toMatchObject({
		spent: { experiments: 0.5 },
		before: 0.25,
		left: 1.5,
	});
	expect((await budget([])).text).toContain(
		"experiments $0.50 ($0.25 more before the budget was set, not counted in it) · labs",
	);
});

test("a send naming a model with no price is refused, naming it, until the person takes it as $0; a priced model passes as before", async () => {
	const { records, budget } = bench();
	await budget(["1"], "a dollar");
	const calls = [
		{ kind: "model", model: "house-model-7", path: [], state: "done" },
		{ kind: "model", model: "claude-sonnet-5-5", path: [], state: "done" },
		{ kind: "model", model: "house-model-7", path: [], state: "done" },
	] as unknown as Parameters<typeof unpricedModelsOf>[1];
	const models = unpricedModelsOf(records, calls);
	expect(models).toEqual(["house-model-7"]);
	const stopped = capGate(records, 0, "a run", {
		models,
		sendLine: "gbench run shop --input-file in.json",
	});
	expect(stopped?.refused).toBe(
		"a run calls house-model-7, with no price: it would pass the budget as $0; nothing sent",
	);
	expect(stopped?.next[0]).toContain('add "house-model-7"');
	expect(stopped?.next[0]).toContain('under "prices" in ');
	expect(stopped?.next[0]).toEndWith("gbench.json");
	expect(stopped?.next[1]).toBe(
		"gbench run shop --input-file in.json --ok '<their words>'",
	);
	expect(
		capGate(records, 0, "a run", { models, ok: "stub, free" }),
	).toBeUndefined();
	expect(
		capGate(records, 0.01, "a stub's replay", { models: [] }),
	).toBeUndefined();
});

/** A run gbench started, ended now, with one Haiku call of `input` plain tokens when given. */
function benchRun(
	records: Records,
	name: string,
	startedAt: string,
	input?: number,
) {
	records.runs.create({
		graphId: "g",
		name,
		threadId: name,
		runId: name,
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		status: "success",
		startedAt,
		endedAt: new Date().toISOString(),
	});
	if (input !== undefined) callOn(records, name, input);
}

function callOn(records: Records, name: string, input: number) {
	records.calls.add({ graphId: "g", name }, {
		kind: "model",
		n: 1,
		lcRunId: `${name}-1`,
		node: "chat",
		path: ["chat"],
		step: 1,
		model: "claude-haiku-5-5",
		provider: "anthropic",
		params: {},
		context: [{ role: "user", parts: [{ type: "text", text: "hi" }] }],
		response: {
			role: "assistant",
			parts: [{ type: "text", text: "ok" }],
			stopReason: "end_turn",
		},
		usage: { input_tokens: input, output_tokens: 5, total_tokens: 0 },
		state: "ended",
		source: "live",
	} as unknown as Parameters<Records["calls"]["add"]>[1]);
}

test("FIX10 NEW-11: a run's cost counts on the cap once its calls come in, even read at $0 at its end; the next run is gated by the last priced one", async () => {
	const { records, budget } = bench();
	await budget(["0.000001"], "next to nothing");
	const since = spendingOf(records)?.cap.since as string;
	benchRun(records, "r1", since);
	expect(spendingOf(records)?.spent.recordings).toBe(0);
	callOn(records, "r1", 100_000);
	const spent = spendingOf(records)?.spent.recordings ?? 0;
	expect(spent).toBeGreaterThan(0);
	// a newer run read at $0 (failed early, its calls not in yet) never lowers the estimate
	benchRun(records, "r2", new Date(Date.parse(since) + 1000).toISOString());
	const estimate = runEstimateOf(records, "g");
	expect(estimate).toMatchObject({ dollars: spent, from: "g/r1" });
	expect(capGate(records, estimate.dollars, "a run of g")?.refused).toContain(
		"over the project's budget",
	);
});

test("T25: money spent is never forgotten: a schema drop carries the experiments' spend, and so does every later one", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-cap-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const openAt = () => Records.open(folder, { home, clock: () => new Date() });
	let records = openAt();
	const path = join(records.project.recordsFolder, "records.sqlite");
	await budgetVerb(
		{ folder, clock: () => new Date(), authHeader: undefined, records },
		{ verb: "budget", args: ["10"], flags: { ok: "ten" }, folder },
	);
	const spend = (dollars: number) => {
		const raw = new Database(path);
		const at = new Date().toISOString();
		raw.run(
			"INSERT INTO samples (id, case_name, version, commit_sha, nodes, sources, cost, cache_read, cache_write, ms, at) VALUES (?, 'c', 'v', 's', '[]', '[]', ?, 0, 0, 1, ?)",
			[`s${dollars}`, dollars, at],
		);
		raw.close();
	};
	// the records as schema 10 left them: an earlier drop carried, replays and a question paid, a failed replay unkept
	records.meta.set("spent_on_dropped", "0.84");
	countUnkept(records, "experiments", 0.13);
	spend(1.25);
	// what an earlier build kept of the questions asked of a replay's call
	const earlier = new Database(path);
	earlier.run(
		"CREATE TABLE sample_questions (sample_id TEXT, cost REAL, at TEXT)",
	);
	earlier.run("INSERT INTO sample_questions VALUES ('s1.25', 0.5, ?)", [
		new Date().toISOString(),
	]);
	earlier.close();
	const upgrade = () => {
		records.close();
		const raw = new Database(path);
		raw.run("UPDATE schema_version SET version = 10");
		raw.close();
		records = openAt();
		return spendingOf(records);
	};
	const before = spendingOf(records);
	const after = upgrade();
	expect(after?.spent.experiments).toBeCloseTo(2.72, 2);
	// the questions' 0.50, told by their table alone, is counted from the drop on
	expect(after?.left).toBeCloseTo((before?.left ?? 0) - 0.5, 2);
	expect(records.samples.spentSince("2000")).toBe(0);
	const shown = await budgetVerb(
		{ folder, clock: () => new Date(), authHeader: undefined, records },
		{ verb: "budget", args: [], flags: {}, folder },
	);
	expect(shown.text).toContain(
		"experiments $2.72 ($2.59 carried from experiments an upgrade dropped)",
	);
	// a later drop keeps it too: the ledger is the project's, not the experiments' tables
	spend(0.4);
	expect(upgrade()?.spent.total).toBeCloseTo(3.12, 2);
});

test("T15: one left figure: show and start (leftText), budget and the page (spendingOf) say the same, carried spend counted", async () => {
	const { records, budget } = bench();
	await budget(["30"], "thirty");
	records.meta.set("spent_on_dropped", "4.13");
	countUnkept(records, "experiments", 0.07);
	const left = `left ${moneyText(spendingOf(records)?.left ?? -1)}`;
	expect(left).toBe("left $25.80");
	expect(leftText(records)).toBe(left);
	expect((await budget([])).text).toContain(`· ${left}`);
});

test("V1-53: a cap set says what it unblocks: the running experiment; with none, the bench's start, never nothing", async () => {
	const { records, budget } = bench();
	const alone = await budget(["5"], "five dollars");
	expect(alone.next).toEqual(["gbench"]);
	const setup = setupOf();
	const { n } = records.experiments.add("why", setup);
	const running = await budget(["6"], "six dollars");
	expect(running.next).toEqual([`gbench show exp:${n}`]);
});
