// The experiments as the page and the index list them: a version's result, what became of it, how far the one under way is,
// and the best so far.
import { expect, test } from "bun:test";
import type { OverviewExperiment } from "@graph-bench/contracts";
import { Overview } from "./overview";
import { type Shop, shopWith } from "./shop.fixture";

const SOONER = "Monday it comes, thank you";
const COLDER = "Monday it comes";

const seen = (shop: Shop) =>
	Overview.of(shop.records).experiments[0] as OverviewExperiment;
const versionIn = (shop: Shop, name: string) =>
	seen(shop).versions.find((each) => each.name === name);

async function shopStarted() {
	const shop = shopWith();
	await shop.judged(shop.start());
	return shop;
}

test("what an experiment is, each version's result against the original, and its best: better on most, less what it is worse on", async () => {
	const shop = await shopStarted();
	expect(seen(shop)).toMatchObject({
		n: 1,
		question: "Customers learn when their order arrives",
		phase: "running",
		step: "shop/write",
		final: "shop/send",
		cases: 12,
		comparisons: [],
	});
	expect(seen(shop).best).toBeUndefined();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	await shop.judged(shop.tryIt(shop.worktree("b", COLDER, "a")));
	const { versions, comparisons, best, questions } = seen(shop);
	expect(questions.map(({ name }) => name)).toEqual([
		"says when",
		"kind",
		"length",
	]);
	expect(versions.map(({ name, why }) => [name, why])).toEqual([
		["original", undefined],
		["v2", `it says: ${SOONER}`],
		["v3", `it says: ${COLDER}`],
	]);
	// v3 was read against v2 too: its result is the one against the original
	const result = comparisons.find(({ n }) => n === versions[2]?.result);
	expect([result?.a, result?.b]).toEqual(["original", "v3"]);
	expect(comparisons.some(({ a, b }) => a === "v2" && b === "v3")).toBe(true);
	expect(best).toEqual({
		version: "v2",
		results: [{ criterion: "says when", standing: "better" }],
	});
	expect(Overview.lineOf(seen(shop))).toEqual({
		n: 1,
		question: "Customers learn when their order arrives",
		phase: "running",
		at: comparisons[0]?.at as string,
		best,
	});
});

test("the version under way says how far its replays are, then its judges; nothing once the line has ended", async () => {
	const shop = await shopStarted();
	const told: string[] = [];
	const tell = () => {
		const { progress } = versionIn(shop, "v2") ?? {};
		if (progress)
			told.push(`${progress.doing} ${progress.done}/${progress.of}`);
	};
	shop.ways.onReplay = tell;
	const line = shop.tryIt(shop.worktree("a", SOONER));
	const mark = Overview.markOf(shop.records);
	const watching = setInterval(tell, 1);
	await shop.judged(line);
	clearInterval(watching);
	expect(told[0]).toBe("replaying 0/18");
	expect(told).toContain("replaying 12/18");
	expect(told.some((each) => each.startsWith("judging 0/"))).toBe(true);
	expect(versionIn(shop, "v2")?.progress).toBeUndefined();
	expect(Overview.markOf(shop.records)).not.toBe(mark);
});

test("a version replayed and not judged can be read, from its first replay until a judge has answered", async () => {
	const shop = await shopStarted();
	const told = new Set<string>();
	const readable = () => versionIn(shop, "v2")?.unjudged ?? false;
	shop.ways.onReplay = (id) =>
		told.add(`${id.split("/")[2]} ${readable() ? "some in" : "none in"}`);
	const made = shop.worktree("a", SOONER);
	await shop.tryIt(made, { until: "replays" });
	expect([...told]).toContain("v2 some in");
	expect(versionIn(shop, "v2")).toMatchObject({ unjudged: true });
	expect(versionIn(shop, "v2")?.result).toBeUndefined();
	expect(versionIn(shop, "original")?.unjudged).toBeUndefined();
	await shop.judged(shop.tryIt(made));
	expect(versionIn(shop, "v2")?.unjudged).toBeUndefined();
	expect(versionIn(shop, "v2")?.result).toBeDefined();
});

test("a version kept is the best whatever else reads better, one dropped is not; what was decided is said, a go-on not", async () => {
	const shop = await shopStarted();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	await shop.judged(shop.tryIt(shop.worktree("b", COLDER)));
	const decide = (version: string, kind: "keep" | "drop" | "continue") =>
		shop.records.decisions.add(1, { version, kind, reason: "read it" });
	decide("v2", "continue");
	expect(versionIn(shop, "v2")?.decided).toBeUndefined();
	decide("v3", "keep");
	expect(versionIn(shop, "v3")?.decided).toEqual({
		kind: "keep",
		reason: "read it",
	});
	expect(seen(shop).best?.version).toBe("v3");
	decide("v3", "drop");
	expect(seen(shop).best?.version).toBe("v2");
});
