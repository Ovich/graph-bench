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

test("an address with a part too many, or a part that names nothing, is refused with the line that works (V1-52)", async () => {
	const shop = shopWith({ conversations: 8 });
	await shop.start();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const name = shop.cases().at(-1) ?? "";
	const show = async (typed: string) =>
		await showAnyVerb(shop.context, {
			verb: "show",
			args: [typed],
			typed,
			flags: {},
			folder: shop.folder,
		});
	const works = async (typed: string, line: string) => {
		const answer = await show(typed);
		expect({ typed, ...answer }).toMatchObject({
			exit: 2,
			next: [`gbench show ${line}`],
		});
		expect((await show(line)).exit).toBe(0);
		return answer.text;
	};
	// a pair is a version's own: after its case, the pair alone is the line
	expect(await works(`exp:1/v1/${name}/p2`, "exp:1/v1/p2")).toContain("p2");
	expect(await works(`v1/${name}/p2`, "exp:1/v1/p2")).toContain("p2");
	for (const [nothing, line] of [
		["p99", ""],
		["zzz", ""],
		["0", ""],
		["2/zzz", "/2"],
		["2/1/zzz", "/2/1"],
	] as const) {
		const says = await works(`v1/${name}/${nothing}`, `v1/${name}${line}`);
		expect(says).toContain(nothing.split("/").at(-1) ?? "");
	}
	expect(await works("exp:1/v1/p99", "v1")).toContain("p99");
	const [last] = shop.records.comparisons.newest(1);
	const pair = `compare:${last?.n}/p1`;
	expect(await works(`${pair}/zzz`, pair)).toContain("zzz");
});

test("F21: a case of the original has an address of its own: show prints it, and reads it back", async () => {
	const shop = shopWith({ conversations: 8 });
	await shop.start();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const name = shop.cases().at(-1) ?? "";
	const pageUrl = "http://localhost:4321/";
	const show = async (typed: string) =>
		await showAnyVerb(
			{ ...shop.context, pageUrl },
			{ verb: "show", args: [typed], typed, flags: {}, folder: shop.folder },
		);
	const own = `exp:1/original/${name}`;
	for (const typed of [`original/${name}`, own, `gbench://shop/${own}`])
		expect(await show(typed)).toMatchObject({
			exit: 0,
			page: `${pageUrl}#${own}`,
		});
	// a version's stays the pair it was judged on
	expect((await show(`v1/${name}`)).page).toMatch(/#exp:1\/compare:\d+\/p\d+$/);
});
