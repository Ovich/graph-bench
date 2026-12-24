// A yes or no question by its answers (runs-cases-waves#D30): how many of each side's replays are a yes, under its result;
// `show <version> --no`, the cases behind each no, beside the other side's answer there.
import { expect, setDefaultTimeout, test } from "bun:test";
import type { ComparisonRecord, Records } from "../records";
import { FILE, type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";
import { yesAnswersOf, yesWordsOf } from "./yes-answers";

// git runs several times a version
setDefaultTimeout(30_000);

const show = (shop: Shop, address: string, flags = {}) =>
	showExperiment(shop.context, {
		verb: "show",
		args: [address],
		flags,
		folder: shop.folder,
	});

/** v1 promises what the shop can't keep, on every replay; the original never does. */
async function promising(): Promise<Shop> {
	const shop = shopWith({ conversations: 8 });
	shop.write(
		FILE.replace(
			"    kind:",
			"    facts: { yes or no: Does it promise only what it can keep? }\n    kind:",
		),
	);
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday, and 10 % off")));
	return shop;
}

test("under a yes or no question's result, how many are a yes on each side; under no other; the nos are offered next", async () => {
	const { text, next } = show(await promising(), "v1");
	expect(text).toMatch(
		/ facts \(judge\): .*\n {18}yes: v1 0 of 18 · original 18 of 18\n/,
	);
	expect(text.match(/yes: /g)).toHaveLength(1);
	expect(next).toContain("gbench show v1 --no");
});

test("--no: each case behind a no, each no with its reason beside the other side's answer; of one question or of all", async () => {
	const shop = await promising();
	const named = show(shop, "v1", { no: "facts" });
	const [head, ...rest] = named.text.split("\n");
	expect(head).toBe("facts: no on v1 18 of 18, original 0 of 18");
	expect(rest.filter((each) => /^r\d+ · ".+"$/.test(each))).toHaveLength(6);
	expect(named.text).toContain('  v1/r1/2 no: "by rule"  |  original/r1/2 yes');
	expect(show(shop, "v1", { no: true }).text).toBe(named.text);
	const one = show(shop, "v1/r1", { no: true });
	expect(one.text.split("\n")).toHaveLength(5);
	expect(named.next).toEqual(["gbench show v1/r1/1 --calls"]);
});

test("--no under its cap: whole cases while they fit, the others named, the wider line", async () => {
	const shop = await promising();
	const { text, next, truncated } = show(shop, "v1", { no: true, max: "100" });
	expect(truncated).toBe(true);
	expect(text).toMatch(/… not whole here: v1\/r\d/);
	expect(next[0]).toBe("gbench show v1 --no --max 400");
	expect(show(shop, "v1", { no: true, max: "none" }).exit).toBe(2);
});

test("--no of a question that isn't one of yes or no, or where none is asked: refused, with those there are", async () => {
	const shop = await promising();
	const other = show(shop, "v1", { no: "kind" });
	expect(other).toMatchObject({
		exit: 2,
		next: ["gbench show v1 --no facts"],
	});
	expect(other.text).toContain(
		'"kind" is no yes or no criterion of v1: they are facts',
	);
	expect(show(shop, "original", { no: true }).exit).toBe(2);
	const none = shopWith({ conversations: 8 });
	await none.start();
	await none.judged(none.tryIt(none.worktree("a", "it comes")));
	expect(show(none, "v1").text).not.toContain("yes: ");
	const refused = show(none, "v1", { no: true });
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("v1 has no yes or no criterion");
});

test("a replay in two pairs counts once; judged twice with two answers, it is said and counted on neither side; a crash is no answer", () => {
	const comparison = {
		n: 1,
		setup: {
			criteria: [{ name: "facts", grader: "yes or no" }],
			pairs: [
				{ id: "p1", case: "r1", a: "a1", b: "b1" },
				{ id: "p2", case: "r1", a: "a1", b: "b2" },
				{ id: "p3", case: "r1", a: "a3", b: "b3" },
			],
			files: [],
		},
	} as unknown as ComparisonRecord;
	const said = (item: string, value: number, from: string) => ({
		reading: "facts",
		item,
		value,
		from,
	});
	const records = {
		comparisons: {
			judgements: () => [
				said("a1", 1, "checks"),
				said("b1", 1, "checks"),
				said("b1", 0, "checks"),
				said("b2", 0, "checks"),
				said("b3", 0, "failed"),
			],
		},
	} as unknown as Records;
	const [facts] = yesAnswersOf(records, comparison);
	expect(facts && yesWordsOf(facts, { a: "original", b: "v1" })).toBe(
		"yes: v1 0 of 1, 1 answered both ways · original 1 of 1",
	);
});
