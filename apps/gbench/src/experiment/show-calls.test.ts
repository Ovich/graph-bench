// `show <version>/<case>/<replay> --calls` (runs-cases-waves#D30): a replay's model calls beside the other side's, those
// answered otherwise alone, or every answer whole, one after the other.
import { expect, setDefaultTimeout, test } from "bun:test";
import { type Shop, shopWith } from "./shop.fixture";
import { callParts, callsHead } from "./show-calls";
import type { CaseShown } from "./show-case";
import { showExperiment } from "./show-verb";

setDefaultTimeout(30_000);

const show = (shop: Shop, address: string, flags = {}) =>
	showExperiment(shop.context, {
		verb: "show",
		args: [address],
		flags,
		folder: shop.folder,
	});

const call = (node: string, content?: string, more = {}) => ({
	node,
	step: node,
	model: "m",
	usage: {},
	...(content === undefined ? {} : { response: { content } }),
	...more,
});
const shownOf = (its: object[], original: object[]) =>
	({
		version: "v1",
		case: "r3",
		replay: 2,
		reference: "original",
		againstReplay: 2,
		sample: { calls: its },
		against: { calls: original },
	}) as unknown as CaseShown;
const textOf = (shown: CaseShown, isAll = false) =>
	[
		callsHead(shown),
		...callParts(shown, isAll).flatMap(({ head, lines }) => [head, ...lines]),
	].join("\n");

const FOUR = [
	call("read", "an order"),
	call("write", "Hello,\nit comes soon"),
	call("check", "fine"),
	call("write", "Hello,\nit comes Monday"),
];
const ORIGINAL = [
	call("read", "an order"),
	call("write", "Hello,\nit comes Tuesday"),
	call("check", "fine"),
	call("write", "Hello,\nit comes Monday"),
];

test("only the calls answered otherwise, each by its step and the line it first differs on, both sides' lines", () => {
	expect(textOf(shownOf(FOUR, ORIGINAL))).toBe(
		[
			"v1/r3/2 · against original/r3/2 · 4 calls, 1 answered otherwise (2)",
			"call 2 write · line 2",
			"  - it comes Tuesday (original)",
			"  + it comes soon (v1)",
		].join("\n"),
	);
	expect(textOf(shownOf(ORIGINAL, ORIGINAL))).toBe(
		"v1/r3/2 · against original/r3/2 · 4 calls, none answered otherwise",
	);
});

test("a call one side alone has, one numbered otherwise there, an answer not kept or never given: each is said", () => {
	expect(
		textOf(
			shownOf(
				[call("write", "one"), call("write", "two"), call("check")],
				[call("read", "an order"), call("write", "1"), call("check", "fine")],
			),
		),
	).toBe(
		[
			"v1/r3/2 · against original/r3/2 · 3 calls, 1 answered otherwise (1)",
			"original's call 1 read · only in original",
			"call 1 write, original's call 2 · line 1",
			"  - 1 (original)",
			"  + one (v1)",
			"call 2 write · only in v1",
			"call 3 check · v1's answer was not kept",
		].join("\n"),
	);
	expect(
		textOf(
			shownOf(
				[call("write", undefined, { usage: null })],
				[call("write", "one")],
			),
		),
	).toContain("call 1 write · v1's never answered");
});

test("--calls all: every call in the order it ran, its number and step over its answers, whole: a text spoilt on both sides is read down each", () => {
	const spoilt = (text: string) => [
		call("write", text),
		call("mend", `${text}, 10 % off`),
	];
	expect(
		textOf(shownOf(spoilt("It comes soon"), spoilt("It comes Monday")), true),
	).toBe(
		[
			"v1/r3/2 · against original/r3/2 · 2 calls, 2 answered otherwise (1, 2)",
			"call 1 write",
			"  original",
			"    It comes Monday",
			"  v1",
			"    It comes soon",
			"call 2 mend",
			"  original",
			"    It comes Monday, 10 % off",
			"  v1",
			"    It comes soon, 10 % off",
		].join("\n"),
	);
	expect(textOf(shownOf(FOUR, ORIGINAL), true)).toContain(
		"call 1 read · the same on both\n    an order\n",
	);
});

test("from the command line: a replay, a case at the replay it lost most, the original refused; capped as the others", async () => {
	const shop = shopWith({ conversations: 8 });
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "it comes")));
	const one = show(shop, "v1/r1/2", { calls: true });
	expect(one.exit).toBe(0);
	expect(one.text).toStartWith("v1/r1/2 · against original/r1/2 · 1 call, 1");
	expect(one.text).toContain("  + it comes (2) (v1)");
	expect(one.next).toEqual([
		"gbench show v1/r1/2 --calls all",
		"gbench show v1/r1/2",
	]);
	const all = show(shop, "v1/r1/2", { calls: "all" });
	expect(all.text).toContain("    it comes (2)");
	expect(show(shop, "v1/r1", { calls: true }).text).toMatch(/^v1\/r1\/\d · /);
	const cut = show(shop, "v1/r1/2", { calls: "all", max: "5" });
	expect(cut.truncated).toBe(true);
	expect(cut.next[0]).toBe("gbench show v1/r1/2 --calls all --max 20");
	for (const [address, calls] of [
		["original/r1/1", true],
		["v1", true],
		["v1/r1/2", "some"],
	] as const)
		expect(show(shop, address, { calls }).exit).toBe(2);
});
