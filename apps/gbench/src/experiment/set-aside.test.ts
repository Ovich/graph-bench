// Versions set aside: kept and read as before, judged no more when the questions change, never the best nor confirmed;
// brought back, judged again from the replays kept. The original never; one under way only once its line has ended.
import { expect, setDefaultTimeout, test } from "bun:test";
import type { VerbAnswer } from "@graph-bench/contracts";
import { Overview } from "./overview";
import { setAsideVerb } from "./set-aside";
import { FILE, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

// git runs several times a version
setDefaultTimeout(60_000);

const FIRST = "Monday it comes, thank you";
const REWORDED = FILE.replace(
	"Which reply would you rather receive?",
	"Which reply would you sooner get?",
);

async function threeVersions() {
	const shop = shopWith();
	await shop.judged(shop.start());
	// --full: read whole, not stopped once better is out of reach
	await shop.judged(
		shop.tryIt(shop.worktree("a", "it comes, thank you"), { full: true }),
	);
	await shop.judged(shop.tryIt(shop.worktree("b", FIRST)));
	const setAside = (names: string[], undo = false) =>
		setAsideVerb(shop.context, {
			verb: "set-aside",
			args: names,
			flags: undo ? { undo: true } : {},
			folder: shop.folder,
		});
	const show = (...args: string[]) =>
		showExperiment(shop.context, {
			verb: "show",
			args,
			flags: {},
			folder: shop.folder,
		});
	const head = (answer: VerbAnswer) => answer.text.split("\n")[0];
	return { shop, setAside, show, head };
}

test("set aside: out of show's list, read as before, judged no more at a change of questions, never the best, neither tried nor finished", async () => {
	const { shop, setAside, show, head } = await threeVersions();
	const aside = await setAside(["v2"]);
	expect(aside.exit).toBe(0);
	expect(aside.text).toStartWith("set aside now: v2. Kept, read as before");
	expect(aside.next).toEqual(["gbench show"]);
	const listed = show();
	expect(listed.text).toContain("\n  set aside: v2\n");
	expect(listed.text).not.toMatch(/\n {2}v2 /);
	shop.write(REWORDED);
	const comparisons = shop.records.comparisons.of(1).length;
	const again = await shop.judged(shop.start());
	expect(again.exit).toBe(0);
	expect(again.text).toContain(
		"\n  asked again of every version but those set aside, v2: kind\n",
	);
	const drawn = shop.records.comparisons.of(1).slice(comparisons);
	expect(drawn.map(({ setup }) => setup.b)).not.toContain("v2");
	expect(drawn.map(({ setup }) => setup.b)).toContain("v1");
	// read on the questions it was last judged on
	expect(head(show("v2"))).toEndWith(
		"· set aside, its results from questions 1",
	);
	expect(show("v2").text).toContain("better");
	expect(Overview.of(shop.records).experiments[0]?.best?.version).not.toBe(
		"v2",
	);
	const shown = Overview.of(shop.records).experiments[0]?.versions;
	expect(shown?.find(({ name }) => name === "v2")?.setAside).toEqual({
		rubric: 1,
	});
	for (const line of [shop.tryIt("v2"), shop.finish("v2")]) {
		const refused = await line;
		expect(refused.exit).toBe(2);
		expect(refused.text).toBe(
			"v2 is set aside: it is neither judged again nor confirmed while it is",
		);
		expect(refused.next).toEqual(["gbench set-aside v2 --undo"]);
	}
});

test("brought back: what is judged again, from the replays kept, by the line given; back in the list", async () => {
	const { shop, setAside, show, head } = await threeVersions();
	await setAside(["v1", "v2"]);
	shop.write(REWORDED);
	await shop.judged(shop.start());
	const back = await setAside(["v2"], true);
	expect(back.exit).toBe(0);
	expect(back.text).toBe(
		`v2 back. set aside now: v1\n  v2 was judged on questions 1; questions 2 are in force: ${back.next[0]} judges it on them from the replays kept, no new replay`,
	);
	expect(back.next[0]).toStartWith("gbench start ");
	const sent = shop.sent.length;
	await shop.judged(shop.start());
	expect(shop.sent).toHaveLength(sent);
	expect(head(show("v2"))).not.toContain("set aside");
	expect(show().text).toContain("\n  set aside: v1\n");
	const current = await setAside(["v2"], true);
	expect(current.text).toBe(
		"v2 back. set aside now: v1\n  its results are on the questions in force: nothing to judge again",
	);
	expect(current.next).toEqual(["gbench show v2"]);
	expect((await setAside(["v1"], true)).text).toStartWith(
		"v1 back. none set aside now",
	);
});

test("the original is never set aside, nor a version not in the experiment", async () => {
	const { setAside } = await threeVersions();
	const original = await setAside(["original"]);
	expect(original.exit).toBe(2);
	expect(original.text).toBe(
		"the original is not set aside: every version is measured against it",
	);
	const unknown = await setAside(["v8"]);
	expect(unknown.exit).toBe(2);
	expect(unknown.text).toBe(
		"no version v8 in exp:1; its versions: original, v1, v2",
	);
});

test("a parent set aside: the version built on it keeps its comparison with it, judged again with it at a change of questions", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	// --full: read whole, not stopped once better is out of reach
	await shop.judged(
		shop.tryIt(shop.worktree("a", "it comes, thank you"), { full: true }),
	);
	const child = shop.worktree("b", FIRST, "a");
	await shop.judged(shop.tryIt(child));
	await setAsideVerb(shop.context, {
		verb: "set-aside",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	});
	shop.write(REWORDED);
	const before = shop.records.comparisons.of(1).length;
	await shop.judged(shop.start());
	const drawn = shop.records.comparisons
		.of(1)
		.slice(before)
		.map(({ setup }) => `${setup.a}-${setup.b}`);
	expect(drawn).toContain("v1-v2");
	expect(drawn).not.toContain("original-v1");
	const verdict = showExperiment(shop.context, {
		verb: "show",
		args: ["v2"],
		flags: {},
		folder: shop.folder,
	});
	expect(verdict.data).toMatchObject({ verdict: { parent: "v1" } });
});

test("one being replayed or judged now is set aside once its line has ended; another goes at once", async () => {
	const { shop, setAside } = await threeVersions();
	shop.ways.wait = { pollMs: 5, takenMs: 4_000, answerMs: 4_000 };
	const line = shop.tryIt("v2", { replays: "4" });
	await Bun.sleep(300);
	const refused = await setAside(["v2"]);
	expect(refused.exit).toBe(2);
	expect(refused.text).toBe(
		"v2 is being replayed or judged now: set aside once that line has ended",
	);
	expect((await setAside(["v1"])).exit).toBe(0);
	await shop.judging();
	await line;
	expect((await setAside(["v2"])).text).toStartWith("set aside now: v1, v2.");
});
