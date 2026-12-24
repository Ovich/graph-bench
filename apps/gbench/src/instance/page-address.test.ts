// What the page shows in its foot, handed to `gbench show`: a comparison, a pair of it, a version not judged yet, one
// replay; each the same thing there as on the page.
import { expect, test } from "bun:test";
import { shopWith } from "../experiment/shop.fixture";
import { shownAs } from "./page-address";
import { showAnyVerb } from "./verb-forms";

test("an address of the page is the thing it names for show, its project before it or not", async () => {
	const shop = shopWith({ conversations: 8 });
	await shop.start();
	const made = shop.worktree("a", "Monday it comes, thank you");
	// no judging agent beside it: its replays are in, its judge files wait
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	await shop.tryIt(made);
	const asked = (typed: string) => shownAs(shop.records, typed);
	const show = async (typed: string) =>
		await showAnyVerb(shop.context, {
			verb: "show",
			args: [typed],
			typed,
			flags: {},
			folder: shop.folder,
		});
	// replayed and not judged: the version, and a pair as its case and which of its replays, the first recorded first
	const first = shop.cases().at(-1) ?? "";
	expect(asked("exp:1/v1")).toBe("v1");
	expect(asked("exp:1/v1/p2")).toBe(`v1/${first}/2`);
	expect(asked(`exp:1/${first}/v1/3`)).toBe(`v1/${first}/3`);
	expect((await show("exp:1/v1/p2")).text).toContain(`v1/${first}`);

	await shop.judged(shop.tryIt(made));
	const [last] = shop.records.comparisons.newest(1);
	const bare = `compare:${last?.n}`;
	for (const before of ["", "exp:1/", "gbench://shop/exp:1/", "gbench://shop/"])
		for (const of of [bare, `${bare}/p2`]) {
			expect(asked(`${before}${of}`)).toBe(of);
			const answer = await show(`${before}${of}`);
			expect(answer).toEqual(await show(of));
			expect(answer.exit).toBe(0);
		}
	for (const page of [
		"exp:1",
		"exp:1/setup",
		"gbench://shop/exp:1/calibration",
	])
		expect(asked(page)).toBe("exp:1");
});

test("what is no experiment's, and what another experiment would answer for, is left as it was typed", async () => {
	const shop = shopWith({ conversations: 8 });
	await shop.start();
	for (const typed of [
		"shop/r1",
		"gbench://shop/shop/r1",
		"shop/r1/0002:system[0]",
		"v8/r1",
		// v1 is of no experiment here, nor of a second one
		"exp:1/v1/p2",
		"exp:2/original",
	])
		expect(shownAs(shop.records, typed)).toBe(typed);
	const answer = await showAnyVerb(shop.context, {
		verb: "show",
		args: ["exp:1/compare:99/p1"],
		typed: "exp:1/compare:99/p1",
		flags: {},
		folder: shop.folder,
	});
	expect(answer.text).toContain("no comparison compare:99/p1");
});
