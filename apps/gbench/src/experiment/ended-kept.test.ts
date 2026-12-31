// An experiment that ended is read once: the running one's writes don't read it again, its own do.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { join } from "node:path";
import type { ExperimentsOverview } from "@graph-bench/contracts";
import { experimentsOverviewResponse } from "../instance/experiments-route";
import { Records } from "../records";
import { EXPERIMENTS_KEPT } from "./experiments-kept";
import { Overview } from "./overview";
import { type Shop, shopWith } from "./shop.fixture";

const SOONER = "Monday it comes, thank you";

const numbered = (shop: Shop, n: number) =>
	Overview.experimentsOf(shop.records).find((each) => each.n === n);
const pageOf = async (shop: Shop) =>
	(
		(await experimentsOverviewResponse(
			shop.records,
		).json()) as ExperimentsOverview
	).experiments;
/** The page's answer with nothing kept from before. */
const readAnew = async (shop: Shop) => {
	Records.forgetMemory(shop.records, EXPERIMENTS_KEPT);
	return await pageOf(shop);
};

/** Its first experiment judged and finished, a second one judged. */
async function twoExperiments() {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	await shop.finish();
	await shop.start();
	return shop;
}

test("a write of the running experiment reads the ended one no more; a write of its own does, and the page says it", async () => {
	const shop = await twoExperiments();
	const ended = numbered(shop, 1);
	expect(ended?.ended).toBeDefined();
	const running = numbered(shop, 2);
	await shop.judged(shop.tryIt(shop.worktree("b", SOONER)));
	expect(numbered(shop, 1)).toBe(ended as NonNullable<typeof ended>);
	expect(numbered(shop, 2)).not.toEqual(running as NonNullable<typeof running>);
	expect(await pageOf(shop)).toEqual(await readAnew(shop));

	const [comparison] = shop.records.comparisons.of(1);
	const its = new Database(
		join(shop.records.project.recordsFolder, "records.sqlite"),
	);
	const sample = shop.records.experiments.held(1)[0]?.sampleId as string;
	for (const [write, value] of [
		["UPDATE samples SET cost = cost + 1 WHERE id = ?", sample],
		["UPDATE experiments SET question = 'another' WHERE n = ?", 1],
		["DELETE FROM judgements WHERE comparison = ?", comparison?.n as number],
		["DELETE FROM comparisons WHERE n = ?", comparison?.n as number],
	] as const) {
		const before = numbered(shop, 1);
		its.run(write, [value]);
		expect(numbered(shop, 1)).not.toBe(before as NonNullable<typeof before>);
		expect(await pageOf(shop)).toEqual(await readAnew(shop));
	}
	its.close();
});
