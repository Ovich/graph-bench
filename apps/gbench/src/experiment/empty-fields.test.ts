// What a set of cases never gives the step and real use does is said once, before a replay is paid for: never a refusal,
// never a field nothing shows filled.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { everyCaseChecked } from "./cases-checked.fixture";
import { recordConversations, type Shop, shopWith } from "./shop.fixture";

setDefaultTimeout(60_000);

const open: Shop[] = [];
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

type Given = Record<string, unknown>;
const EMPTY: Given = { opening: "", notes: [], extra: {}, late: null };

/** So many cases given this, and other runs of the graph, each given what is said of it. */
const shopOf = (
	conversations: number,
	others: readonly Given[],
	givenIn: (n: number) => Given = () => EMPTY,
) => {
	const shop = shopWith({ conversations, givenIn });
	open.push(shop);
	recordConversations(shop.records, others.length, {
		first: conversations,
		givenIn: (n) => others[n - conversations - 1] ?? {},
	});
	return shop;
};
const times = (count: number, given: Given): Given[] =>
	Array(count).fill(given);
const emptyLines = (text: string) =>
	text.split("\n").filter((each) => each.includes("empty in all"));

test("a field empty in every case, filled in other runs at that step: start says it with the counts, the last 20 runs read", async () => {
	const shop = shopOf(4, [
		...times(9, { opening: "Hello" }),
		...times(11, EMPTY),
		...times(5, { opening: "older than the last 20" }),
	]);
	const said = await shop.start();
	expect(said.exit).toBe(0);
	expect(emptyLines(said.text)).toEqual([
		"  empty in all 4 cases, filled in 9 of the last 20 other runs: opening. If real use fills it, the comparison is not fair: record cases that have it",
	]);
});

test("said once for a set of cases: not by the same start, nor by a try of some of them; again with one case more", async () => {
	const shop = shopOf(4, [EMPTY, ...times(3, { opening: "Hello" })]);
	expect(emptyLines((await shop.start()).text)).toHaveLength(1);
	expect(emptyLines((await shop.start()).text)).toEqual([]);
	expect(everyCaseChecked(shop.context)).toEqual([]);
	shop.write(
		(await Bun.file(shop.path).text()).replace(
			"  better:",
			'    r5: { shows: "one more", run: shop/r5 }\n  better:',
		),
	);
	expect(emptyLines((await shop.start()).text)).toEqual([
		"  empty in all 5 cases, filled in 3 of 3 other runs: opening. If real use fills it, the comparison is not fair: record cases that have it",
	]);
});

test("a try on cases that all lack it says it, where the whole list had it on some", async () => {
	const shop = shopOf(6, [], (n) => (n > 3 ? { opening: "Hello" } : EMPTY));
	expect(emptyLines((await shop.start()).text)).toEqual([]);
	const notes: string[] = [];
	shop.context.notes = notes;
	const made = shop.worktree("a", "Monday it comes, thank you");
	await shop.judged(shop.tryIt(made, { cases: "3" }));
	await shop.judged(shop.tryIt(made, { cases: "3", replays: "4" }));
	expect(notes.filter((each) => each.includes("empty in all"))).toEqual([
		"empty in all 3 cases, filled in 3 of 3 other runs: opening. If real use fills it, the comparison is not fair: record cases that have it",
	]);
});

test("several fields, the most filled first; one filled in fewer than a tenth of the runs is left out", async () => {
	const shop = shopOf(3, [
		{ opening: "Hello", notes: ["a"], late: 0, extra: { rare: 1 } },
		...times(4, { notes: ["a"], late: false }),
		...times(10, EMPTY),
	]);
	expect(emptyLines((await shop.start()).text)).toEqual([
		"  empty in all 3 cases, filled in some of 15 other runs: notes (5), late (5). If real use fills them, the comparison is not fair: record cases that have them",
	]);
});

test("nothing is said of a field no run fills, of one a case fills, nor of fewer than three cases", async () => {
	const none = shopOf(4, times(3, EMPTY));
	const one = shopOf(4, times(3, { opening: "Hello" }), (n) =>
		n === 2 ? { opening: "Hi" } : EMPTY,
	);
	const two = shopOf(2, times(3, { opening: "Hello" }));
	const alone = shopOf(4, []);
	for (const shop of [none, one, two, alone])
		expect(emptyLines((await shop.start()).text)).toEqual([]);
});
