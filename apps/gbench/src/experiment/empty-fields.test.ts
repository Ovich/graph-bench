// What every case of a set has empty is named once, before a replay is paid for: never a refusal.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { everyCaseChecked } from "./cases-checked.fixture";
import { recordConversations, type Shop, shopWith } from "./shop.fixture";

setDefaultTimeout(60_000);

const open: Shop[] = [];
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

type Given = Record<string, unknown>;

const shopOf = (conversations: number, givenIn: (n: number) => Given) => {
	const shop = shopWith({ conversations, givenIn });
	open.push(shop);
	return shop;
};
const emptyLines = (text: string) =>
	text.split("\n").filter((each) => each.includes("empty in all"));

test("a field empty in every case, one an object holds too: start names them; none a case fills, nor what a list holds", async () => {
	const shop = shopOf(4, (n) => ({
		opening: n % 2 ? "" : null,
		brief: { document: {}, language: "fr", notes: n === 2 ? ["a"] : [] },
		lines: [{ proof: "" }],
		count: 0,
		late: false,
	}));
	const said = await shop.start();
	expect(said.exit).toBe(0);
	expect(emptyLines(said.text)).toEqual([
		"  empty in all 4 cases: opening, brief.document. If real use fills one of them, the comparison is not fair: record cases that have it",
	]);
});

test("a field only some cases have, empty there, is empty in all", async () => {
	const shop = shopOf(3, (n) => (n === 1 ? { opening: "" } : {}));
	expect(emptyLines((await shop.start()).text)).toEqual([
		"  empty in all 3 cases: opening. If real use fills it, the comparison is not fair: record cases that have it",
	]);
});

test("said once for a set of cases: not by the same start, nor by a try of some of them; again with one case more", async () => {
	const shop = shopOf(4, () => ({ opening: "" }));
	expect(emptyLines((await shop.start()).text)).toHaveLength(1);
	expect(emptyLines((await shop.start()).text)).toEqual([]);
	expect(everyCaseChecked(shop.context)).toEqual([]);
	recordConversations(shop.records, 1, {
		first: 4,
		givenIn: () => ({ opening: "" }),
	});
	shop.write(
		(await Bun.file(shop.path).text()).replace(
			"  better:",
			'    r5: { shows: "one more", run: shop/r5 }\n  better:',
		),
	);
	expect(emptyLines((await shop.start()).text)).toEqual([
		"  empty in all 5 cases: opening. If real use fills it, the comparison is not fair: record cases that have it",
	]);
});

test("a try on cases that all lack it says it, once, where the whole list had it on some", async () => {
	const shop = shopOf(6, (n) => ({ opening: n > 3 ? "Hello" : "" }));
	expect(emptyLines((await shop.start()).text)).toEqual([]);
	const notes: string[] = [];
	shop.context.notes = notes;
	const made = shop.worktree("a", "Monday it comes, thank you");
	await shop.judged(shop.tryIt(made, { cases: "3" }));
	await shop.judged(shop.tryIt(made, { cases: "3", replays: "4" }));
	expect(notes.filter((each) => each.includes("empty in all"))).toEqual([
		"empty in all 3 cases: opening. If real use fills it, the comparison is not fair: record cases that have it",
	]);
});

test("nothing is said where a case fills each field, nor of fewer than three cases", async () => {
	const one = shopOf(4, (n) => ({ opening: n === 2 ? "Hi" : "" }));
	const two = shopOf(2, () => ({ opening: "" }));
	for (const shop of [one, two])
		expect(emptyLines((await shop.start()).text)).toEqual([]);
});
