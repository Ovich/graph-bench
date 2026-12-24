// An experiment opens on a goal, a graph and a commit, and takes what is played after (runs-cases-waves, rules 1, 2, 3, 4, 7,
// 11): one case a conversation, those drawn before first, the same line taking more once more is played.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "../lib/git-fixture";
import type { ExperimentRecord } from "../records";
import { casesThere } from "./cases-picked";
import { Overview } from "./overview";
import {
	FILE,
	MODEL,
	type Shop,
	type ShopMade,
	shopWith,
} from "./shop.fixture";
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

const running = ({ records }: Shop) =>
	records.experiments.running() as ExperimentRecord;
const askedOf = (shop: Shop, version: string) =>
	casesAskedOf(running(shop).setup, version);
const headOf = (shop: Shop) => git(shop.folder, "rev-parse", "HEAD");
const conversationsOf = ({ records }: Shop, names: readonly string[]) =>
	new Set(names.map((name) => records.cases.get(name)?.thread)).size;

test("rule 1: a goal and a step are enough: it opens on today's commit, no case and no question, nothing sent", async () => {
	const shop = shopOf({ conversations: 3 });
	shop.records.recordings.stop();
	shop.write(GOAL);
	const { text, next, exit } = await shop.start();
	expect(exit).toBe(0);
	expect(text.split("\n").slice(0, 3)).toEqual([
		`exp:1 opened · measured from ${headOf(shop).slice(0, 7)}, today's commit`,
		"  no case yet, recording is off",
		"  no question yet: replays run, nothing is judged",
	]);
	expect(text).toMatch(
		/\n {2}the latest recording: 1, \d{4}-\d\d-\d\d \d\d:\d\d, 3 conversations\n/,
	);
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
		/^exp:1 goes on · measured from [0-9a-f]{7}, today's commit · 5 conversations\n/,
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
		"3 conversations there, not 5: the same line takes more once they are in",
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

test("rule 4: a count passes over the conversation of a case picked by name; one drawn before it was named still counts", async () => {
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
});

test("a file refused stays on the page as it was written, its step with it", async () => {
	const shop = shopOf({ conversations: 1 });
	writeFileSync(
		join(shop.folder, "experiment.yaml"),
		GOAL.replace("safe to replay: all", "read: nowhere"),
	);
	expect((await shop.start()).exit).toBe(2);
	const [setup] = Overview.of(shop.records).setups ?? [];
	expect(setup).toMatchObject({
		graph: "shop",
		step: "write",
		done: 1,
		drafted: { at: expect.any(String) },
	});
});
