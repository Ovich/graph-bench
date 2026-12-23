// sequential-testing §2.7: a version whose round stopped for futility stays among the versions tried, so the bar of every
// version after it counts it, as it would have had its round gone on.
import { expect, test } from "bun:test";
import type { ExperimentRecord } from "../records";
import { type Shop, shopWith } from "./shop.fixture";

const FIRST = "Monday it comes, thank you";

const experimentOf = (shop: Shop) =>
	shop.records.experiments.get(1) as ExperimentRecord;

test("SQ4: a version whose round stopped stays among those tried: the next version's bar counts it", async () => {
	const shop = shopWith({ conversations: 6 });
	await shop.judged(shop.start());
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	const [first = ""] = experimentOf(shop).setup.versions.slice(1);
	shop.records.experiments.round(1, first, {
		wave0: [],
		done: [],
		tries: [{ at: "2026-12-23T13:41:00Z" }],
		stopped: { afterWave: 1, why: "futility", at: "2026-12-23T14:06:00Z" },
	});
	expect(experimentOf(shop).setup.rounds?.[first]?.stopped?.why).toBe(
		"futility",
	);
	// --full: past the stop before wave 0 that 6 conversations now meet, so the bar it was drawn at is there to read
	await shop.judged(
		shop.tryIt(shop.worktree("b", "it comes Monday"), { full: true }),
	);
	const [, second = ""] = experimentOf(shop).setup.versions.slice(1);
	const drawn = shop.records.comparisons
		.of(1)
		.findLast(({ setup }) => setup.b === second && setup.a !== second);
	expect(drawn?.setup.tried).toBe(2);
});
