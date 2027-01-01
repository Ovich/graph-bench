// The project's daily budget (node-replay#D17): set in the person's words, extended for a day, both counted from midnight; a
// $0 send always goes, a paid one needs a budget and room in it.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { leftText } from "../experiment/verdict";
import { moneyText } from "../lib/money-text";
import { Records } from "../records";
import { setupOf } from "../records/recorded-fixture";
import { budgetBriefLine, budgetVerb } from "./budget-verb";
import { spendingOf, unpricedModelsOf } from "./reading";
import { CAP_LINE } from "./reading/daily-budget";
import { spendMonthOf } from "./reading/spend-log";
import {
	beforePurge,
	capGate,
	countPurged,
	countUnkept,
	runEstimateOf,
} from "./spending-cap";

const NOON = new Date(2026, 11, 30, 12, 0);

/** A project whose clock stands still at noon, until moved. */
function bench() {
	const home = mkdtempSync(join(tmpdir(), "gbench-cap-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	let now = NOON;
	const clock = () => now;
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	const budget = (args: string[], ok?: string, extend?: string) =>
		budgetVerb(context, {
			verb: "budget",
			args,
			flags: { ...(ok ? { ok } : {}), ...(extend ? { extend } : {}) },
			folder,
		});
	return {
		records,
		budget,
		file: join(folder, "gbench.json"),
		at: (hour: number, minute = 0, day = 30) => {
			now = new Date(2026, 11, day, hour, minute);
		},
	};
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
	expect(zero.text).toContain("today: spent $0.00 of $0.00 · left $0.00");
	expect(capGate(records, 0.01, "a round")?.refused).toContain(
		"over the project's budget",
	);
	expect(capGate(records, 0, "a $0 round")).toBeUndefined();
	expect(capGate(records, null, "an unpriced send")).toBeDefined();
	await budget(["0.05"], "five cents");
	expect(capGate(records, 0.05, "a round")).toBeUndefined();
	const over = capGate(records, 0.06, "a round");
	expect(over?.refused).toContain(
		"passes the day's $0.050, which only the person extends; it starts again at midnight; nothing sent",
	);
	expect(over?.next).toEqual([
		"gbench budget --extend 0.01 --ok '<their words>'",
	]);
});

test("the day's spend starts again at midnight, and the extension goes with it; what was left isn't carried over", async () => {
	const { records, budget, at } = bench();
	await budget(["15"], "fifteen a day");
	at(23, 50);
	countUnkept(records, "experiments", 14);
	expect(capGate(records, 2, "a round")?.next).toEqual([
		"gbench budget --extend 1.00 --ok '<their words>'",
	]);
	const extended = await budget([], "ten more today", "10");
	expect(extended.text).toContain(
		"today: spent $14.00 of $15.00 + $10.00 extension · left $11.00 · starts again at midnight, in 10 min",
	);
	expect(extended.text).toContain('$10.00 more, today only: "ten more today"');
	expect(capGate(records, 2, "a round")).toBeUndefined();
	expect(capGate(records, 11.5, "a round")?.next).toEqual([
		"gbench budget --extend 10.50 --ok '<their words>'",
	]);
	at(0, 0, 31);
	expect(spendingOf(records)).toEqual({
		aDay: 15,
		extension: 0,
		ok: "fifteen a day",
		spent: { total: 0, experiments: 0, labs: 0, recordings: 0 },
		left: 15,
		startsAgainAt: new Date(2027, 0, 1).toISOString(),
	});
	expect(capGate(records, 15, "a round")).toBeUndefined();
	expect(capGate(records, 15.01, "a round")).toBeDefined();
});

test("a purge under way at midnight leaves the new day its own count, nothing of the day before", async () => {
	const { records, budget, at } = bench();
	await budget(["15"], "fifteen");
	at(23, 59);
	countUnkept(records, "labs", 4);
	const before = beforePurge(records);
	at(0, 1, 31);
	countUnkept(records, "labs", 1);
	countPurged(records, before);
	expect(spendingOf(records)?.spent.labs).toBe(1);
});

test("an extension is today's whole, in place of the one before; 0 takes it back; the person's words, and a daily budget first", async () => {
	const { records, budget } = bench();
	expect((await budget([], "ten more", "10")).text).toContain(
		"no daily budget to extend",
	);
	await budget(["15"], "fifteen");
	expect((await budget([], undefined, "10")).next).toEqual([
		"gbench budget --extend 10 --ok '<their words>'",
	]);
	expect((await budget([], "yes", "lots")).exit).toBe(EXIT.refused);
	await budget([], "ten more", "10");
	await budget([], "twenty in all", "20");
	expect(spendingOf(records)?.extension).toBe(20);
	await budget([], "no more", "0");
	expect(spendingOf(records)?.extension).toBe(0);
	await budget(["20"], "twenty a day and five today", "5");
	expect(spendingOf(records)).toMatchObject({ aDay: 20, extension: 5 });
});

test("the daily budget is written in gbench.json, the rest of it as it stood; written there by hand it counts as it is", async () => {
	const { records, budget, file } = bench();
	const said = await budget(["15"], "fifteen");
	expect(said.text).toContain(`written in ${file}`);
	expect(readFileSync(file, "utf8")).toBe(
		'{\n  "budget": { "dollars a day": 15 }\n}\n',
	);
	const own = '{\n\t"replay": { "at once": 2 },\n\t"tags": "./t.mjs"\n}\n';
	writeFileSync(file, own);
	// a file that names none: the last one given
	expect(spendingOf(records)?.aDay).toBe(15);
	await budget(["2.5"], "less");
	expect(readFileSync(file, "utf8")).toBe(
		own.replace("{\n\t", '{\n\t"budget": { "dollars a day": 2.5 },\n\t'),
	);
	await budget(["30"], "thirty");
	expect(readFileSync(file, "utf8")).toContain(
		'"budget": { "dollars a day": 30 },\n\t"replay": { "at once": 2 },',
	);
	writeFileSync(file, '{ "budget": { "dollars a day": 7 } }');
	expect(spendingOf(records)).toMatchObject({ aDay: 7, left: 7 });
	expect(spendingOf(records)?.ok).toBeUndefined();
	writeFileSync(file, '{ "budget": ');
	const broken = await budget(["9"], "nine");
	expect(broken.exit).toBe(EXIT.refused);
	expect(broken.text).toContain("nothing changed: ");
	expect(readFileSync(file, "utf8")).toBe('{ "budget": ');
	expect(spendingOf(records)?.aDay).toBe(30);
});

test("a budget given with no end is a day's no more: nothing paid is sent, and why it is asked for again is said", async () => {
	const { records, budget } = bench();
	records.meta.set(
		"spending_cap",
		JSON.stringify({ dollars: 20, ok: "twenty", at: "", since: "" }),
	);
	const why = "the $20.00 given before had no end; a budget is a day's now";
	expect(capGate(records, 0.02, "a run")?.refused).toContain(why);
	expect((await budget([])).text).toContain(why);
	expect(budgetBriefLine(records)).toContain(why);
	await budget(["15"], "fifteen a day");
	expect(budgetBriefLine(records)).toBe("budget: $15.00 left today of $15.00");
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
	const since = new Date(NOON.getTime() - 60_000).toISOString();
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
	// the records as schema 10 left them: replays and a question paid, what is not kept counted
	countUnkept(records, "experiments", 0.97);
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
	expect(shown.text).toContain("experiments $2.72 · labs");
	// a later drop keeps it too: the ledger is the project's, not the experiments' tables
	spend(0.4);
	expect(upgrade()?.spent.total).toBeCloseTo(3.12, 2);
});

test("T15: one left figure: show and start (leftText), budget and the page (spendingOf) say the same, carried spend counted", async () => {
	const { records, budget } = bench();
	await budget(["30"], "thirty");
	countUnkept(records, "experiments", 4.2);
	const left = `left ${moneyText(spendingOf(records)?.left ?? -1)}`;
	expect(left).toBe("left $25.80");
	expect(leftText(records)).toBe("left today $25.80");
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

test("a run of the day before counts on that day's line, and leaves it once deleted", () => {
	const { records } = bench();
	expect(spendMonthOf(records).days).toEqual([]);
	benchRun(records, "r1", new Date(2026, 11, 29, 15).toISOString(), 100_000);
	const [yesterday] = spendMonthOf(records).days;
	expect(yesterday?.day).toBe(new Date(2026, 11, 29).toISOString());
	expect(yesterday?.dollars).toBeGreaterThan(0);
	records.deleteRuns([{ graphId: "g", name: "r1", runId: "r1" }]);
	expect(spendMonthOf(records).days).toEqual([]);
});
