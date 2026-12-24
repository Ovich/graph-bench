// An experiment opens on a goal, a graph and a commit, and takes what is played after (runs-cases-waves, rules 1, 2, 3, 4, 7,
// 11): one case a conversation, those drawn before first, the same line taking more once more is played.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { VerbRequest } from "@graph-bench/contracts";
import { stepCasesSaid } from "../cases";
import { git } from "../lib/git-fixture";
import { recordVerbWith } from "../recording";
import type { ExperimentRecord } from "../records";
import { casesThere } from "./cases-picked";
import { Overview } from "./overview";
import { setupNoted } from "./setups";
import {
	FILE,
	MODEL,
	recordConversations,
	type Shop,
	type ShopMade,
	shopWith,
} from "./shop.fixture";
import { showExperiment } from "./show-verb";
import { casesAskedOf } from "./waves";

// git runs several times a version
setDefaultTimeout(60_000);

const open: Shop[] = [];
const shopOf = (made?: ShopMade) => {
	const shop = shopWith(made);
	open.push(shop);
	return shop;
};
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

/** The goal, the step and what a replay may do: no case, no question. */
const GOAL = `person:
  see: Customers learn when their order arrives
  work_on: shop/write
agent:
  may pay for: [${MODEL}]
  safe to replay: all
`;
/** The same, its questions asked, on what is played since. */
const ASKING = FILE.replace("  cases: { from: recording:1 }\n", "");
const SOONER = "thank you, Monday it comes";

const SHOW = { verb: "show", args: [], flags: {}, folder: "" } as VerbRequest;

const running = ({ records }: Shop) =>
	records.experiments.running() as ExperimentRecord;
const askedOf = (shop: Shop, version: string) =>
	casesAskedOf(running(shop).setup, version);
const headOf = (shop: Shop) => git(shop.folder, "rev-parse", "HEAD");
const conversationsOf = ({ records }: Shop, names: readonly string[]) =>
	new Set(names.map((name) => records.cases.get(name)?.thread)).size;

test("rule 1: a goal and a step are enough: it opens on today's commit, no case and no question, nothing sent", async () => {
	const shop = shopOf({ conversations: 0 });
	shop.record(3, undefined, `${headOf(shop)}+0a1b2c3d`);
	shop.records.recordings.stop();
	shop.write(GOAL);
	const { text, next, exit } = await shop.start();
	expect(exit).toBe(0);
	// section 3's answer, no line more
	expect(
		text.replace(/\d{4}-\d\d-\d\d \d\d:\d\d/, "<when>").split("\n"),
	).toEqual([
		`exp:1 opened · measured from ${headOf(shop).slice(0, 7)}, today's commit`,
		"  no case yet, recording is off",
		"  no rubric yet: replays run, nothing is judged",
		`  the latest recording: 2, <when>, 3 cases on ${headOf(shop).slice(0, 7)}`,
	]);
	expect(next).toEqual(["gbench record on, then play the app"]);
	expect(shop.sent).toEqual([]);
	expect(running(shop).setup.rubric.criteria).toEqual([]);

	const tried = await shop.tryIt(shop.worktree("a", SOONER));
	expect(tried.exit).toBe(2);
	expect(tried.text).toContain("no case of shop/write yet");
	expect(tried.next).toEqual(["gbench record on, then play the app"]);
	expect(shop.sent).toEqual([]);
	expect(running(shop).setup.versions).toEqual(["original"]);
});

test("rule 1: without a goal, or with the final step's questions and no final step, it does not open", async () => {
	const shop = shopOf({ conversations: 0 });
	shop.write(GOAL.replace(/ {2}see: .*\n/, ""));
	const refused = await shop.start();
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("see: missing");
	shop.write(
		`${GOAL}  at the final step: { better: { warm: "Which is warmer?" } }\n`,
	);
	expect((await shop.start()).text).toContain(
		"at the final step: needs final: <graph>/<step>",
	);
	expect(shop.records.experiments.list()).toEqual([]);
});

test("rule 2: what is played since it opened is its cases; an earlier recording only where the file names it", async () => {
	const shop = shopOf({ conversations: 3 });
	const thereNow = async (from: string) => {
		shop.write(ASKING.replace("agent:\n", `agent:\n${from}`));
		expect((await shop.start()).text).toStartWith(
			shop.records.experiments.list().length ? "exp:1 " : "",
		);
		const { listed } = casesThere(shop.context, running(shop));
		return listed.map(({ run }) => run).sort();
	};
	expect(await thereNow("")).toEqual([]);
	shop.record(2);
	expect(await thereNow("")).toEqual(["r4", "r5"]);
	expect(await thereNow("  cases: { from: shop }\n")).toEqual(["r4", "r5"]);
	expect(await thereNow("  cases: { from: recording:1 }\n")).toEqual([
		"r1",
		"r2",
		"r3",
	]);
	expect(
		await thereNow("  cases: { from: [shop, recording:1] }\n"),
	).toHaveLength(5);
	expect((await shop.start()).text).toMatch(
		/^exp:1 goes on · measured from [0-9a-f]{7}, today's commit · 5 cases\n/,
	);
});

test("rule 3: a count is of conversations, one place of each; those drawn before come first, for every version; more of them adds to them", async () => {
	const shop = shopOf({ conversations: 1 });
	shop.write(ASKING);
	await shop.start();
	const turns = (n: number) => `customer-${n % 20}`;
	// 20 conversations of two runs each
	shop.record(40, turns);
	const v1 = shop.worktree("a", SOONER);
	await shop.judged(shop.tryIt(v1, { cases: "8" }));
	const eight = askedOf(shop, "v1");
	expect(eight).toHaveLength(8);
	expect(conversationsOf(shop, eight)).toBe(8);
	const sent = shop.sent.length;

	// played since, whatever their place in the order: 16 is those 8 and 8 others
	shop.record(10, (n) => `later-${n}`);
	await shop.judged(shop.tryIt("v1", { cases: "16" }));
	const sixteen = askedOf(shop, "v1");
	expect(sixteen.slice(0, 8)).toEqual(eight);
	expect(conversationsOf(shop, sixteen)).toBe(16);
	expect(shop.sent).toHaveLength(2 * sent);
	expect(new Set(shop.sent).size).toBe(shop.sent.length);

	const v2 = shop.worktree("b", "Monday, thank you");
	await shop.judged(shop.tryIt(v2, { cases: "8" }));
	expect(askedOf(shop, "v2")).toEqual(eight);
});

test("rule 3: fewer there than asked: it takes those and says so; the same line takes more once they are played", async () => {
	const shop = shopOf({ conversations: 1 });
	shop.write(ASKING);
	await shop.start();
	shop.record(3);
	shop.context.notes = [];
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "5" }));
	expect(shop.context.notes).toContain(
		"3 cases there, not 5: the same line takes more once they are in",
	);
	expect(askedOf(shop, "v1")).toHaveLength(3);
	shop.record(4);
	shop.context.notes = [];
	await shop.judged(shop.tryIt("v1", { cases: "5" }));
	expect(askedOf(shop, "v1")).toHaveLength(5);
	expect(shop.context.notes.join("\n")).not.toContain(
		"the same line takes more",
	);
	expect(shop.sent).toHaveLength(2 * 5 * 3);
});

test("rule 4: a case picked by name counts among the number asked, and its conversation is drawn once", async () => {
	const shop = shopOf({ conversations: 1 });
	shop.write(ASKING);
	await shop.start();
	// r2 and r8 are places of the same conversation, and so on
	shop.record(12, (n) => `customer-${n % 6}`);
	const v1 = shop.worktree("a", SOONER);
	await shop.judged(shop.tryIt(v1, { cases: "r8" }));
	await shop.judged(shop.tryIt("v1", { cases: "all" }));
	const names = askedOf(shop, "v1");
	expect(names).toContain("r8");
	expect(names).not.toContain("r2");
	expect(names).toHaveLength(6);
	const [drawn = ""] = names.filter((name) => name !== "r8");
	await shop.judged(shop.tryIt("v1", { cases: drawn, replays: "4" }));
	expect(casesThere(shop.context, running(shop), "v1").order).toContain(drawn);
});

test("one count of the conversations, in start, try, show and on the page: a picked case's among them (V1-10)", async () => {
	const shop = shopOf({ conversations: 1 });
	shop.write(ASKING);
	await shop.start();
	shop.record(8);
	const v1 = shop.worktree("a", SOONER);
	const alone = await shop.judged(shop.tryIt(v1, { cases: "r4" }));
	expect(alone.text).toContain("partial: 1 of 8 cases, picked. ");
	const started = await shop.start();
	expect(started.text.split("\n")[0]).toEndWith(" · 8 cases");
	shop.context.notes = [];
	await shop.judged(shop.tryIt(v1, { cases: "9" }));
	expect(shop.context.notes).toContain(
		"8 cases there, not 9: the same line takes more once they are in",
	);
	expect(showExperiment(shop.context, SHOW).text).toContain(
		"works on shop/write, 8 cases",
	);
	expect(Overview.of(shop.records).experiments[0]).toMatchObject({
		cases: 8,
		recorded: 8,
	});
});

test("rule 7: a try reads the file as it is: a fault in it stops the line, nothing sent; right again, its questions are asked", async () => {
	const shop = shopOf({ conversations: 1 });
	shop.write(ASKING);
	await shop.start();
	shop.record(2);
	const v1 = shop.worktree("a", SOONER);
	shop.write(ASKING.replace("words 2-12", "wordz"));
	const refused = await shop.tryIt(v1, { cases: "2" });
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("experiment.yaml: 1 fault\n");
	expect(shop.sent).toEqual([]);
	shop.write(ASKING.replace("words 2-12", "words 2-20"));
	expect((await shop.judged(shop.tryIt(v1, { cases: "2" }))).exit).toBe(0);
	const { criteria } = running(shop).setup.rubric;
	expect(criteria.map(({ check }) => check)).toContain("words 2-20");
});

test("rule 11: cases played on another commit than the original's are said by the first try that takes them, once", async () => {
	const shop = shopOf({ conversations: 1 });
	const older = headOf(shop);
	shop.commit(shop.folder, "it comes Monday, sorry");
	const original = headOf(shop);
	shop.write(ASKING);
	await shop.start();
	shop.record(3, undefined, older);
	shop.record(5, undefined, original);
	const v1 = shop.worktree("a", SOONER);
	shop.context.notes = [];
	await shop.judged(shop.tryIt(v1, { cases: "8" }));
	expect(shop.context.notes).toContain(
		`3 of 8 were played on ${older.slice(0, 7)}, not on the original's ${original.slice(0, 7)}`,
	);
	shop.context.notes = [];
	await shop.judged(shop.tryIt("v1", { cases: "8", replays: "4" }));
	expect(shop.context.notes.join("\n")).not.toContain("played on");
});

test("the page: the conversations as they come, their first words, their cases and the original's replays, until a version joins; then how many of those there", async () => {
	const shop = shopOf({ conversations: 2 });
	shop.write(ASKING);
	await shop.start();
	const shown = () => Overview.of(shop.records).experiments[0];
	expect(shown()).toMatchObject({ cases: 0, recorded: 0, conversations: [] });
	shop.record(3, (n) => `customer-${n % 2}`);
	expect(shown()).toMatchObject({
		cases: 0,
		recorded: 2,
		conversations: [
			{ id: "customer-1", said: "question of r5", runs: 2, cases: [] },
			{ id: "customer-0", said: "question of r4", runs: 1, cases: [] },
		],
	});
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "1" }));
	expect(shown()).toMatchObject({ cases: 1, recorded: 2 });
	expect(shown()?.conversations).toBeUndefined();

	// ended, what is played after is the next one's
	await shop.finish();
	shop.record(4, (n) => `later-${n}`);
	expect(shown()).toMatchObject({ cases: 1, recorded: 2 });
	expect(shown()?.playing).toBeUndefined();
});

test("the page: how long its graph is played, from the first run of the stretch, a minute after the last one; none with recording off", async () => {
	const shop = shopOf({ conversations: 1 });
	shop.write(ASKING);
	await shop.start();
	const { records } = shop;
	const playing = () => Overview.of(records).experiments[0]?.playing;
	expect(playing()).toBeUndefined();
	const opened = Date.parse(
		(records.experiments.get(1) as { opened: string }).opened,
	);
	const at = (seconds: number) =>
		new Date(opened + seconds * 1000).toISOString();
	const run = (name: string, from: number, to?: number) => {
		const ref = { graphId: "shop", name };
		records.runs.create({
			...ref,
			runId: `run-${name}`,
			threadId: "played",
			startedBy: "unknown",
			byBench: false,
			worktree: "",
			commit: "",
			input: { messages: [{ role: "user", content: `said at ${name}` }] },
			startedAt: at(from),
		} as never);
		if (to !== undefined)
			records.runs.update(ref, { status: "success", endedAt: at(to) } as never);
	};
	records.recordings.start();
	run("p1", 10, 20);
	expect(playing()).toEqual({ since: at(10), until: at(80) });
	run("p2", 200, 210);
	run("p3", 260);
	// running now, by what its thread opened with: the name its case will have
	expect(playing()).toEqual({
		since: at(200),
		now: [{ opens: "said at p1" }],
	});
	records.runs.update({ graphId: "shop", name: "p3" }, {
		status: "success",
		endedAt: at(300),
	} as never);
	expect(playing()).toEqual({ since: at(200), until: at(360) });
	records.recordings.stop();
	expect(playing()).toBeUndefined();
});

test("one more run in the thread of a case is that case's: running, it is no case to come", async () => {
	const shop = shopOf({ conversations: 1 });
	shop.write(ASKING);
	await shop.start();
	shop.record(2, (n) => `customer-${n}`);
	const running = (name: string, threadId: string) =>
		shop.records.runs.create({
			graphId: "shop",
			name,
			runId: `run-${name}`,
			threadId,
			startedBy: "unknown",
			byBench: false,
			worktree: "",
			commit: "",
			input: { topic: `asked at ${name}` },
			startedAt: shop.context.clock().toISOString(),
		} as never);
	const its = () => Overview.of(shop.records).experiments[0];
	running("p1", "customer-2");
	expect(its()).toMatchObject({ recorded: 2 });
	expect(its()?.playing?.since).toBeDefined();
	expect(its()?.playing).not.toHaveProperty("until");
	expect(its()?.playing?.now).toBeUndefined();
	running("p2", "customer-9");
	expect(its()?.playing?.now).toEqual([{ opens: "asked at p2" }]);
});

test("runs kept without their model calls are no case, in start, try, show and on the page: why, and what to type; those kept with them are", async () => {
	const shop = shopOf({ conversations: 1 });
	shop.write(GOAL);
	await shop.start();
	shop.record(4, (n) => `customer-${n % 2}`, undefined, true);
	const why =
		"4 runs came in without their model calls, which capture keeps: none can be replayed";
	const next = "gbench capture on, then play the app";
	const again = await shop.start();
	expect(again.text).toContain("  no case yet, recording is on\n");
	expect(again.text).toContain(`\n  ${why}\n`);
	expect(again.next).toEqual([next]);
	const tried = await shop.tryIt(shop.worktree("a", SOONER), { cases: "2" });
	expect(tried.text).toContain(`no case of shop/write yet; ${why}`);
	expect(tried.text).not.toContain("called no model");
	expect(tried.next).toEqual([next]);
	const stands = showExperiment(shop.context, SHOW);
	expect(stands.text).toContain("  works on shop/write, no case yet\n");
	expect(stands.text).toContain(`\n  ${why}\n`);
	expect(stands.next).toContain(next);
	const page = () => Overview.of(shop.records).experiments[0];
	expect(page()).toMatchObject({
		recorded: 0,
		conversations: [],
		noCase: { why, next },
		// the person's yes is what is missing (runs-cases-waves#D36)
		yourTurn: { kind: "capture" },
	});

	shop.record(3);
	expect((await shop.start()).text).toContain(" · 3 cases\n");
	expect(page()?.recorded).toBe(3);
	expect(page()?.noCase).toBeUndefined();
	expect(page()?.yourTurn).toBeUndefined();
});

test("V1-57: gbench record counts a graph's runs as start does, and gives start's reason and line", async () => {
	const shop = shopOf({ conversations: 0 });
	writeFileSync(
		join(shop.folder, "langgraph.json"),
		JSON.stringify({ graphs: { shop: "./shop.py:graph" } }),
	);
	const recorded = async () => {
		const { text, next } = await recordVerbWith(() => 0, stepCasesSaid)(
			shop.context,
			{
				...SHOW,
				verb: "record",
			},
		);
		const line = text.split("\n").find((each) => each.startsWith("  shop: "));
		return { line, next };
	};
	const why =
		"4 runs came in without their model calls, which capture keeps: none can be replayed";
	shop.record(4, (n) => `customer-${n % 2}`, undefined, true);
	expect(await recorded()).toMatchObject({
		line: `  shop: 4 runs, no case of shop yet; ${why}`,
		next: ["gbench capture on", "gbench record off", expect.any(String)],
	});
	// one the bench ran itself has its calls
	shop.record(1);
	const one = `  shop: 5 runs, 1 case of shop/write; ${why}`;
	expect((await recorded()).line).toBe(one);

	shop.write(GOAL.replace("agent:", "agent:\n  cases: { from: shop }"));
	await shop.start();
	// the experiment takes what is played since: none of those
	expect((await recorded()).line).toBe(
		"  shop: 5 runs, no case of shop/write yet",
	);
	shop.record(2, (n) => `later-${n}`);
	expect((await shop.start()).text).toContain(" · 2 cases\n");
	expect(await recorded()).toMatchObject({
		line: "  shop: 7 runs, 2 cases of shop/write",
		next: ["gbench record off", expect.any(String)],
	});
});

test("show before a version: no rubric yet and the conversations, the page's own; none, how to have some", async () => {
	const shop = shopOf({ conversations: 1 });
	shop.write(GOAL);
	await shop.start();
	const empty = showExperiment(shop.context, SHOW);
	expect(empty.text.split("\n").slice(1, 3)).toEqual([
		"  works on shop/write, no case yet",
		"  no rubric yet",
	]);
	expect(empty.next).toEqual(["play the app: recording is on"]);

	shop.record(3, (n) => `customer-${n % 2}`);
	const some = showExperiment(shop.context, SHOW);
	const [page] = Overview.of(shop.records).experiments;
	expect(some.text.split("\n").slice(1, 5)).toEqual([
		`  works on shop/write, ${page?.recorded} cases`,
		"  no rubric yet",
		...(page?.conversations ?? []).map(
			({ said, runs }) => `  "${said}" · ${runs} run${runs > 1 ? "s" : ""}`,
		),
	]);
	expect(page?.conversations).toHaveLength(2);
	expect(some.next[0]).toStartWith("git worktree add ");
});

test("show of one finished with nothing: no case, no rubric, neither still to come", async () => {
	const shop = shopOf({ conversations: 1 });
	shop.write(GOAL);
	await shop.start();
	await shop.finish();
	const over = showExperiment(shop.context, { ...SHOW, args: ["exp:1"] });
	expect(over.text.split("\n").slice(1, 3)).toEqual([
		"  works on shop/write, no case",
		"  no rubric",
	]);
});

test("V1-60: an ended experiment keeps the count it ended with, its recording still open", async () => {
	const shop = shopOf({ conversations: 2 });
	shop.write(
		ASKING.replace("agent:", "agent:\n  cases: { from: recording:1 }"),
	);
	await shop.start();
	const sizes = () => ({
		shown: showExperiment(shop.context, {
			...SHOW,
			args: ["exp:1"],
		}).text.split("\n")[1],
		page: Overview.of(shop.records).experiments[0]?.recorded,
	});
	await shop.finish();
	const ended = sizes();
	expect(ended.page).toBe(2);
	// the same recording goes on
	recordConversations(shop.records, 3, { first: 2 });
	// another experiment's work has the ended one read again
	shop.records.experiments.setup(
		1,
		shop.records.experiments.get(1)?.setup as never,
	);
	expect(sizes()).toEqual(ended);
});

test("V1-46: show of one finished with a conversation and no rubric: the one there is", async () => {
	const shop = shopOf({ conversations: 1 });
	shop.write(GOAL);
	await shop.start();
	shop.record(1);
	await shop.finish();
	const over = showExperiment(shop.context, { ...SHOW, args: ["exp:1"] });
	expect(over.text.split("\n").slice(1, 3)).toEqual([
		"  works on shop/write, 1 case",
		"  no rubric",
	]);
});

test("one count everywhere: the same words asked on two threads are one case, in start, try, show and on the page", async () => {
	const shop = shopOf({ conversations: 1 });
	shop.write(ASKING);
	await shop.start();
	recordConversations(shop.records, 4, {
		first: 1,
		askedOf: (n) => (n > 3 ? "the same words" : `question ${n}`),
	});
	expect((await shop.start()).text).toContain(" · 3 cases\n");
	expect(showExperiment(shop.context, SHOW).text).toContain(", 3 cases\n");
	expect(Overview.of(shop.records).experiments[0]?.recorded).toBe(3);
	expect(casesThere(shop.context, running(shop)).order).toHaveLength(3);
});

test("a folder whose code is a version's of an earlier experiment is that version, asked what the line asks; one of this experiment's is refused", async () => {
	const shop = shopOf({ conversations: 3 });
	shop.write(FILE);
	await shop.start();
	const first = shop.worktree("a", SOONER);
	await shop.judged(shop.tryIt(first, { cases: "2" }));
	await shop.finish();
	await shop.start();
	const same = shop.worktree("b", SOONER);
	git(same, "commit", "--amend", "-qm", "said again", "--date", "2000-01-01");
	const tried = await shop.judged(
		shop.tryIt(same, { cases: "r2", replays: "3" }),
	);
	expect(tried.exit).toBe(0);
	expect(askedOf(shop, "v1")).toEqual(["r2"]);

	const other = shop.worktree("c", SOONER);
	git(other, "commit", "--amend", "-qm", "and again", "--date", "2001-01-01");
	const refused = await shop.tryIt(other, { cases: "r3", replays: "3" });
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("has committed the very code of v1");
	expect(refused.next).toEqual(["gbench try v1 --cases r3 --replays 3"]);
});

test("V1-36: a draft counts each question written once, those at the final step with the others", () => {
	const shop = shopOf();
	shop.write(
		`${FILE}  at the final step: { better: { facts: Which promises less? }, must not worsen: { warm: Which is warmer? } }\n`,
	);
	setupNoted(shop.records, shop.folder, shop.path);
	expect(Overview.setupsOf(shop.records)[0]?.questions).toEqual({
		written: 5,
		of: 5,
	});
});

test("a file refused stays on the page as it was written", async () => {
	const shop = shopOf({ conversations: 1 });
	writeFileSync(
		join(shop.folder, "experiment.yaml"),
		GOAL.replace("safe to replay: all", "read: nowhere"),
	);
	expect((await shop.start()).exit).toBe(2);
	const [setup] = Overview.of(shop.records).setups ?? [];
	expect(setup).toMatchObject({
		graph: "shop",
		done: 1,
	});
});
