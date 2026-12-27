// A yes or no question by its answers (runs-cases-waves#D30): how many of each side's replays are a yes, under its result;
// `show <version> --no`, the cases behind each no, beside the other side's answer there.
import { expect, setDefaultTimeout, test } from "bun:test";
import type { ComparisonRecord, Records } from "../records";
import { FILE, type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";
import { Work } from "./work";
import { reasonsAddressOf, yesAnswersOf, yesWordsOf } from "./yes-answers";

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
	const none = shopWith({ conversations: 8 });
	await none.start();
	await none.judged(none.tryIt(none.worktree("a", "it comes")));
	expect(show(none, "v1").text).not.toContain("yes: ");
	const refused = show(none, "v1", { no: true });
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("v1 has no yes or no criterion");
});

test("the original's reasons are named, its comparison against itself at a pair with a no; not judged yet, that is said; a case of it prints its own", async () => {
	const shop = shopWith({ conversations: 8 });
	shop.write(
		FILE.replace(
			"    kind:",
			"    facts: { yes or no: Does it promise only what it can keep? }\n    kind:",
		),
	);
	shop.commit(shop.folder, "Monday, and 10 % off");
	await shop.start();
	// its replays are in, its judge files wait
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	await shop.tryIt("original");
	const before = show(shop, "original", { no: true });
	expect(before.text).toBe("original is not judged yet");
	expect(before.next).toEqual(["gbench show original"]);
	const tried = await shop.judged(shop.tryIt("original"));
	const [itself] = shop.records.comparisons.newest(1);
	const pair = `compare:${itself?.n}/p1`;
	expect(tried.text).toContain(
		`\n  each answer and its reason: gbench show ${pair}\n`,
	);
	const named = show(shop, "original", { no: true });
	expect(named.exit).toBe(2);
	expect(named.text).toBe(
		`the original is judged against itself, its reasons in ${pair}: --no reads a version`,
	);
	expect(named.next).toEqual([`gbench show ${pair}`]);
	// two replays read beside each other, then the third, left alone
	expect(show(shop, "original/r1/2").text).toContain(
		"\n  facts: replay 1 no (by rule) · replay 2 no (by rule)\n",
	);
	expect(show(shop, "original/r1").text).toContain(
		"\n  kind: neither · by rule\n",
	);
	expect(show(shop, "original/r1/3").text).toContain(
		"\n  facts: replay 3 no (by rule)\n",
	);
});

test("a judging cut short is not judged yet, its next the line that goes on; not answered once its file is given up", async () => {
	const shop = shopWith({ conversations: 8 });
	shop.write(
		FILE.replace(
			"    kind:",
			"    facts: { yes or no: Does it promise only what it can keep? }\n    kind:",
		),
	);
	shop.commit(shop.folder, "Monday, and 10 % off");
	await shop.start();
	await shop.judged(shop.tryIt("original"));
	// v1's replays are in, its judge files wait
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	await shop.tryIt(shop.worktree("a", "it comes, 10 % off"));
	const cut = show(shop, "v1", { no: true });
	expect(cut.text).toContain(
		'  v1/r1/1 not judged yet  |  original/r1/1 no: "by rule"',
	);
	expect(cut.text).not.toContain("not answered");
	expect(cut.next[0]).toBe("gbench judge");
	const [comparison] = shop.records.comparisons.newest(1);
	const handed = Work.handed(shop.records);
	for (const { path } of comparison?.setup.files ?? [])
		handed.set(path, { at: 0, times: 3 });
	const givenUp = show(shop, "v1", { no: true });
	expect(givenUp.text).toContain("  v1/r1/1 not answered  |  original/r1/1 no");
	expect(givenUp.next).toEqual(["gbench show v1"]);
});

test("the pair named of the original is one with a no; none has one, its comparison", () => {
	const comparison = {
		n: 4,
		setup: {
			criteria: [{ name: "facts", grader: "yes or no" }],
			pairs: [
				{ id: "p1", case: "r1", a: "a1", b: "a2" },
				{ id: "p2", case: "r2", a: "a3", b: "a4" },
			],
			files: [],
		},
	} as unknown as ComparisonRecord;
	const answered = (last: number) =>
		({
			comparisons: {
				judgements: () =>
					[1, 1, 1, last].map((value, at) => ({
						reading: "facts",
						item: `a${at + 1}`,
						value,
						from: "checks",
					})),
			},
		}) as unknown as Records;
	expect(reasonsAddressOf(answered(0), comparison)).toBe("compare:4/p2");
	expect(reasonsAddressOf(answered(1), comparison)).toBe("compare:4");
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
