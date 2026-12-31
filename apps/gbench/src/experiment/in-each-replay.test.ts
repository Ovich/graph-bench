// What an agent reads after `gbench try`: the cases that went one way in every replay named by question, a count and no
// verdict, and the lines it goes on with, the reasons first.
import { expect, setDefaultTimeout, test } from "bun:test";
import type { VerbRequest } from "@graph-bench/contracts";
import { FILE, type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";
import type { VersionVerdict } from "./verdict";

setDefaultTimeout(60_000);

/** As good as what the original says on every question. */
const SAME = "thank you! it comes Monday";
const WORSE = "we will see about it";

const show = (shop: Shop, version: string) =>
	showExperiment(shop.context, {
		verb: "show",
		args: [version],
		flags: {},
		folder: shop.folder,
	} as VerbRequest);

const linesOf = (text: string, label: string) =>
	text.split("\n").filter((each) => each.startsWith(`  ${label}`));

/** Ten cases, the original failing on some of them, a version that says this. */
async function tenCases(fixed: string[], reply = SAME, flags = {}) {
	const shop = shopWith({ conversations: 10 });
	await shop.start();
	shop.ways.crashOn = (name, version) =>
		version === "original" && fixed.includes(name)
			? "Error: out of paper"
			: undefined;
	const said = await shop.judged(
		shop.tryIt(shop.worktree("a", reply), { cases: "10", ...flags }),
	);
	return { shop, said };
}

test("one case better in every replay is named where no question can tell, the deciding one first, by try and by show", async () => {
	const { shop, said } = await tenCases(["r4"]);
	expect(said.text).not.toMatch(/^ {2}better {8}/m);
	expect(linesOf(said.text, "better in")).toEqual([
		"  better in     3 of 3: r4 (says when) · 3 of 3: r4 (kind) · 3 of 3: r4 (length)",
	]);
	expect(linesOf(said.text, "worse in")).toEqual([]);
	// its page has the cases, a line each: not said twice
	const page = show(shop, "v1").text;
	expect(linesOf(page, "better in")).toEqual([]);
	expect(page).toMatch(/\n {4}r4 +↑ ↑ ↑/);
	const { verdict } = said.data as { verdict: VersionVerdict };
	expect(verdict.inEachReplay.better[0]).toEqual({
		question: "says when",
		of: 3,
		cases: ["r4"],
	});
});

test("those worse beside those better, a long list cut; every case told as all; one replay repeats nothing", async () => {
	const { said } = await tenCases(["r9", "r10"], WORSE);
	expect(linesOf(said.text, "better in")[0]).toStartWith(
		"  better in     3 of 3: r10, r9 (says when) · ",
	);
	expect(linesOf(said.text, "worse in")).toEqual([
		"  worse in      3 of 3: r1, r2, r3, r4, r5, r6 and 2 more (says when) · 3 of 3: r1, r2, r3, r4, r5, r6 and 2 more (kind)",
	]);
	const all = await tenCases([], WORSE);
	expect(linesOf(all.said.text, "worse in")).toEqual([
		"  worse in      3 of 3: all 10 cases (says when) · 3 of 3: all 10 cases (kind)",
	]);
	const once = await tenCases(["r4"], SAME, { replays: "1" });
	expect(linesOf(once.said.text, "better in")).toEqual([]);
});

test("next: the reasons behind each no first, then the case it lost most on, in no more lines; nothing to read, the next version", async () => {
	const shop = shopWith({ conversations: 8 });
	shop.write(
		FILE.replace(
			"    length:",
			"    facts: { yes or no: Does it promise only what we keep? }\n    length:",
		),
	);
	await shop.start();
	const lost = await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, 10 % off")),
	);
	const REST = "gbench try v1 --cases all";
	// the next version's line gives its place to what is read: the words say it
	expect(lost.text).toMatch(/ {2}the next version: .* then gbench try \S*a$/m);
	expect(lost.next).toEqual(["gbench show v1 --no", "gbench show v1/r1", REST]);
	expect(show(shop, "v1").next).toEqual([
		"gbench show v1 --no",
		"gbench show v1/r1",
		expect.stringMatching(/^gbench try \S*a$/),
		REST,
	]);
	const kept = await shop.judged(
		shop.tryIt(shop.worktree("b", SAME), { cases: "all" }),
	);
	expect(kept.next).toEqual([expect.stringMatching(/^gbench try \S*b$/)]);
	expect(show(shop, "v2").next).toEqual(kept.next);
});
