// An experiment opens on a goal, a graph and a commit (runs-cases-waves, rules 1, 7, 11), its cases named or not.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { VerbRequest } from "@graph-bench/contracts";
import { git } from "../lib/git-fixture";
import { recordVerb } from "../recording";
import type { ExperimentRecord } from "../records";
import { Overview } from "./overview";
import { setupNoted } from "./setups";
import {
	FILE,
	MODEL,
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
const SOONER = "thank you, Monday it comes";

const SHOW = { verb: "show", args: [], flags: {}, folder: "" } as VerbRequest;

const running = ({ records }: Shop) =>
	records.experiments.running() as ExperimentRecord;
const askedOf = (shop: Shop, version: string) =>
	casesAskedOf(running(shop).setup, version);
const headOf = (shop: Shop) => git(shop.folder, "rev-parse", "HEAD");

test("rule 1: a goal and a step are enough: it opens on today's commit, no case and no question, nothing sent", async () => {
	const shop = shopOf({ conversations: 0 });
	shop.record(3, undefined, `${headOf(shop)}+0a1b2c3d`);
	shop.write(GOAL);
	const { text, next, exit } = await shop.start();
	expect(exit).toBe(0);
	// section 3's answer, no line more
	expect(text.split("\n")).toEqual([
		`exp:1 opened · measured from ${headOf(shop).slice(0, 7)}, today's commit · no case in its list`,
		"  name the cases under cases:, each with what it should show",
		"  no rubric yet: replays run, nothing is judged",
	]);
	expect(next).toEqual(["gbench case"]);
	expect(shop.sent).toEqual([]);
	expect(running(shop).setup.rubric.criteria).toEqual([]);

	const tried = await shop.tryIt(shop.worktree("a", SOONER));
	expect(tried.exit).toBe(2);
	expect(tried.text).toContain("no case of shop/write yet");
	expect(tried.next).toEqual(["gbench case"]);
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

test("rule 7: a try reads the file as it is: a fault in it stops the line, nothing sent; right again, its questions are asked", async () => {
	const shop = shopOf({ conversations: 1 });
	shop.write(FILE);
	await shop.start();
	shop.record(2);
	const v1 = shop.worktree("a", SOONER);
	shop.write(FILE.replace("words 2-12", "wordz"));
	const refused = await shop.tryIt(v1, { cases: "2" });
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("experiment.yaml: 1 fault\n");
	expect(shop.sent).toEqual([]);
	shop.write(FILE.replace("words 2-12", "words 2-20"));
	expect((await shop.judged(shop.tryIt(v1, { cases: "2" }))).exit).toBe(0);
	const { criteria } = running(shop).setup.rubric;
	expect(criteria.map(({ check }) => check)).toContain("words 2-20");
});

test("rule 11: cases that ran on another commit than the original's are said by the first try that takes them, once", async () => {
	const shop = shopOf({ conversations: 1 });
	const older = headOf(shop);
	shop.commit(shop.folder, "it comes Monday, sorry");
	const original = headOf(shop);
	shop.write(FILE);
	await shop.start();
	shop.record(3, undefined, older);
	shop.record(5, undefined, original);
	const v1 = shop.worktree("a", SOONER);
	shop.context.notes = [];
	await shop.judged(shop.tryIt(v1, { cases: "8" }));
	expect(shop.context.notes).toContain(
		`3 of 8 have their run on ${older.slice(0, 7)}, not on the original's ${original.slice(0, 7)}`,
	);
	shop.context.notes = [];
	await shop.judged(shop.tryIt("v1", { cases: "8", replays: "4" }));
	expect(shop.context.notes.join("\n")).not.toContain("ran on");
});

test("V1-57: gbench record counts the threads a graph's steps called a model in, and says why the other runs fill no case", async () => {
	const shop = shopOf({ conversations: 0 });
	const recorded = async () => {
		const { text, next } = await recordVerb(shop.context, {
			...SHOW,
			verb: "record",
		});
		const line = text.split("\n").find((each) => each.startsWith("  shop: "));
		return { line, next };
	};
	const why =
		"4 runs came in without their model calls, which capture keeps: none can be replayed";
	shop.record(4, (n) => `customer-${n % 2}`, undefined, true);
	expect(await recorded()).toMatchObject({
		line: `  shop: 4 runs, ${why}`,
		next: ["gbench capture on", expect.any(String)],
	});
	// one the bench ran itself has its calls
	shop.record(1);
	const one = `  shop: 5 runs, shop/write called a model in 1 thread; ${why}`;
	expect((await recorded()).line).toBe(one);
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
