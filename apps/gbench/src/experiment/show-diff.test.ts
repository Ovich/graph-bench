// `show <version> --diff`: only the lines that differ from what a version is judged against, before any judging too; a side
// that crashed, nothing changed, more than an answer holds.
import { expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "../lib/git-fixture";
import { type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

// git runs several times a version
setDefaultTimeout(30_000);

const FOUR = ["Hello,", "it comes Tuesday", "at noon", "The shop"].join("\n");

const read = (
	shop: Shop,
	address: string | undefined,
	flags: Record<string, string | boolean> = {},
) =>
	showExperiment(shop.context, {
		verb: "show",
		args: address ? [address] : [],
		flags: { diff: true, ...flags },
		folder: shop.folder,
	});

/** A shop with nobody judging: its replays are in, its judge files wait. */
async function shopUnjudged(original?: string): Promise<Shop> {
	const shop = shopWith({ conversations: 8 });
	if (original) shop.commit(shop.folder, original);
	shop.ways.wait = { pollMs: 5, takenMs: 50, answerMs: 60_000 };
	await shop.start();
	return shop;
}

test("a version not judged yet is read in one command: a line a case, its changed lines alone, how many are the same", async () => {
	const shop = await shopUnjudged(FOUR);
	await shop.tryIt(shop.worktree("a", FOUR.replace("Tuesday", "Monday")));
	const { text, next, exit, truncated } = read(shop, "v1");
	const [head, first, ...rest] = text.split("\n");
	expect(head).toBe("exp:1 · v1 · against the original · 6 cases");
	expect(first).toMatch(/^r\d+ · ".+" · replay 1 of 3 · 3 lines the same$/);
	expect(rest.slice(0, 2)).toEqual([
		"  - it comes Tuesday",
		"  + it comes Monday",
	]);
	expect(text).not.toContain("at noon");
	expect({ exit, truncated }).toEqual({ exit: 0, truncated: false });
	expect(next).toEqual([`gbench show v1/${first?.split(" ")[0]}`]);
});

test("a long text in a state's field: its changed lines alone, under the field, the case's three replays whole", async () => {
	const lines = Array.from(
		{ length: 94 },
		(_, at) =>
			`Nurse ${at} works the early shift on this day, and rests the next`,
	);
	// the shop counts its replays at an output's end: on a line after the state, the same on both sides
	const stateOf = (its: string[]) =>
		`${JSON.stringify({ shown: its.join("\n") }, null, 2)}\nreplayed`;
	const changed = lines.map((line, at) =>
		at === 20 || at === 70 ? `${line} two` : line,
	);
	const linesSaid = [
		"  in shown:",
		`  - ${lines[20]}`,
		`  + ${changed[20]}`,
		`  - ${lines[70]}`,
		`  + ${changed[70]}`,
	].join("\n");
	const shop = await shopUnjudged(stateOf(lines));
	await shop.tryIt(shop.worktree("a", stateOf(changed)));
	const name = read(shop, "v1").text.match(/^(r\d+) /m)?.[1];
	const { text, truncated } = read(shop, `v1/${name}`);
	expect(truncated).toBe(false);
	expect(text.match(/ · 93 lines the same$/gm)).toHaveLength(3);
	expect(text.split(linesSaid)).toHaveLength(4);
});

test("nothing changed is counted, never listed", async () => {
	const shop = await shopUnjudged();
	const same = shop.worktree("a", "for now");
	writeFileSync(join(same, "notes.txt"), "the same reply, by other code");
	git(same, "add", ".");
	shop.commit(same, "thank you, it comes Monday");
	await shop.tryIt(same);
	const answer = read(shop, "v1");
	expect(answer.text).toBe(
		"exp:1 · v1 · against the original · 6 cases, nothing changed",
	);
	expect(answer.next).toEqual(["gbench show v1"]);
});

test("one side crashed: said with its cause, never its whole other side as removed", async () => {
	const shop = await shopUnjudged();
	shop.ways.crashOn = (caseName, version) =>
		version !== "original" && caseName === "r2"
			? "TypeError: no day"
			: undefined;
	await shop.tryIt(shop.worktree("a", "Monday it comes"));
	const { text } = read(shop, "v1");
	expect(text).toContain(
		"v1 failed: TypeError: no day; the original gave an output",
	);
});

test("judged: the replay it lost most, then a case's replays, one replay; on the text its judges read", async () => {
	const shop = shopWith({ conversations: 8 });
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "it comes")));
	const { text, next } = read(shop, "v1");
	expect(text).toContain(", the one it was worst on · 0 lines the same");
	expect(text).toContain("  + it comes");
	const name = next[0]?.split("/")[1];
	const its = read(shop, `v1/${name}`).text;
	expect(its.split("\n")[0]).toMatch(
		new RegExp(
			`^exp:1 · v1/${name} · ".+" · against the original · 3 replays$`,
		),
	);
	expect(its.match(/^replay \d of 3/gm)).toHaveLength(3);
	expect(its.match(/the one it was worst on/g)).toHaveLength(1);
	expect(read(shop, `exp:1/v1/${name}/2`).text).toContain("replay 2 of 3");
	// the version's own show, which lost, says to read the case it lost most on
	expect(read(shop, "v1", { diff: false }).next).toEqual([
		"gbench show v1/r1",
		"gbench try ../a",
		"gbench try v1 --cases all",
	]);
});

test("bounded: cases whole while they fit, the others named, the wider line; --max its own", async () => {
	const shop = await shopUnjudged();
	const long = Array.from({ length: 40 }, (_, at) => `line ${at} is new`);
	await shop.tryIt(shop.worktree("a", long.join("\n")));
	const some = read(shop, "v1", { max: "500" });
	expect(some.truncated).toBe(true);
	expect(some.text.length).toBeLessThan(2_400);
	expect(some.text).toContain("… not whole here: v1/r");
	expect(some.next[0]).toBe("gbench show v1 --diff --max 2000");
	const cut = read(shop, "v1", { max: "50" });
	expect(cut.text.length).toBeLessThan(500);
	expect(cut.text).toMatch(/… \d+ characters and \d+ lines more/);
	expect(read(shop, "v1", { max: "8000" }).truncated).toBe(false);
	expect(read(shop, "v1", { max: "few" }).exit).toBe(2);
});

test("no version to read, the original, a case that isn't there: refused with a line that works", async () => {
	const shop = await shopUnjudged();
	await shop.tryIt(shop.worktree("a", "Monday it comes"));
	for (const [address, flags, line] of [
		[undefined, {}, "gbench show v1 --diff"],
		["exp:1", {}, "gbench show v1 --diff"],
		["v1", { against: "original" }, "gbench show v1 --diff"],
		["original", {}, "gbench show original"],
		["v1/zz", {}, "gbench show v1/r1"],
	] as const)
		expect(read(shop, address, flags)).toMatchObject({
			exit: 2,
			next: [line],
		});
});
