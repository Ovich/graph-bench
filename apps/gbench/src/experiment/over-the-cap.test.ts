// A wave the budget stops: the person is asked once, for what the wave needs to its end, at what the version's own replays
// cost (V1-53); `show <version>` says it stopped and asks the same (V1-54).
import { expect, setDefaultTimeout, test } from "bun:test";
import { spendingOf } from "../cost";
import { setDailyBudget, setExtension } from "../cost/daily-budget";
import { type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

// git runs several times a version
setDefaultTimeout(30_000);

/** Ten times what the recorded calls cost. */
const DEARER = 0.1;

const show = (shop: Shop, address?: string) =>
	showExperiment(shop.context, {
		verb: "show",
		args: address ? [address] : [],
		flags: {},
		folder: shop.folder,
	});

/** The original's 18 replays in, then a version whose replays cost ten times the recorded ones, stopped by the cap. */
const cap = 0.7;

async function stoppedByTheCap() {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt("original"));
	setDailyBudget(shop.records, cap, "a fixture's", "2026-12-19T10:00:00.000Z");
	shop.ways.costOf = (version) => (version === "original" ? 0.01 : DEARER);
	const made = shop.worktree("a", "Monday it comes, thank you");
	const stopped = await shop.tryIt(made);
	return { shop, made, stopped };
}

const askedIn = (next: readonly string[]) =>
	Number(
		/^gbench budget --extend ([\d.]+) --ok '<their words>'$/.exec(
			next[0] ?? "",
		)?.[1],
	);

test("V1-53: asked once, for the wave to its end at this version's own price; with it the same line goes through", async () => {
	const { shop, made, stopped } = await stoppedByTheCap();
	expect(stopped.exit).toBe(2);
	expect(stopped.text).toContain("over the project's budget: ");
	const spent = spendingOf(shop.records)?.spent.total ?? 0;
	const sent = shop.sent.filter((id) => id.includes("/v1/")).length;
	const asked = askedIn(stopped.next);
	// what the replays in flight cost is in: nothing asked is spent already
	expect(cap + asked).toBeGreaterThanOrEqual(spent + (18 - sent) * DEARER);
	expect(cap + asked).toBeLessThan(spent + (18 - sent) * DEARER * 1.2);
	// not raised: the same line sends nothing and asks the same
	const again = await shop.tryIt(made);
	expect(askedIn(again.next)).toBe(asked);
	setExtension(shop.records, asked, "a fixture's", "2026-12-19T11:00:00.000Z");
	expect((await shop.judged(shop.tryIt(made))).exit).toBe(0);
	expect(shop.sent.filter((id) => id.includes("/v1/"))).toHaveLength(18);
});

test("V1-54: show <version> says the cap stopped it and asks the line's figure first; raised, the try line; through, neither", async () => {
	const { shop, made, stopped } = await stoppedByTheCap();
	const shown = show(shop, "v1");
	expect(shown.text).toContain("stopped · over the project's budget");
	expect(shown.next).toEqual([stopped.next[0] ?? "", "gbench try v1"]);
	expect(show(shop).text).toContain("stopped · over the project's budget");
	// one figure: the line's cause, which the page shows, the version's own words, its ask
	const figure = `$${(cap + askedIn(stopped.next)).toFixed(2)}`;
	expect(stopped.text).toContain("only the person extends");
	for (const address of [undefined, "v1"])
		expect(show(shop, address).text).toContain(
			`over the project's budget, a day's of ${figure} in all takes it to its end`,
		);
	// the original is whole: nothing stopped it
	expect(show(shop, "original").text).not.toContain("stopped");
	setExtension(
		shop.records,
		askedIn(stopped.next),
		"a fixture's",
		"2026-12-19T11:00:00.000Z",
	);
	expect(show(shop, "v1").next).toEqual(["gbench try v1"]);
	await shop.judged(shop.tryIt(made));
	expect(show(shop, "v1").text).not.toContain("stopped");
});
