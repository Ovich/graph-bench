// sequential-testing §2.5 with C3-5: the allowed region a version's "better" must leave is the original's own band around
// no change, the A/A self-check's `spread`, never that comparison's chance interval.
import { expect, test } from "bun:test";
import { type Shop, shopWith } from "../experiment/shop.fixture";
import { originalItselfOf } from "./comparison-state";
import { bandHeldTo } from "./round-stop";
import { verdictsOf } from "./verdicts";

async function started(): Promise<Shop> {
	const shop = shopWith();
	await shop.judged(shop.start());
	return shop;
}

test("C3-5: the band a wave is held to is the A/A verdict's spread around no change, never its interval", async () => {
	const shop = await started();
	const [itself] = shop.records.comparisons
		.of(1)
		.filter(({ setup }) => setup.selfCheck);
	expect(itself).toBeDefined();
	const aa = verdictsOf(
		itself?.setup ?? ({} as never),
		shop.records.comparisons.judgements(itself?.n ?? 0),
	);
	for (const verdict of aa) {
		const band = bandHeldTo(shop.records, itself as never, verdict.reading);
		expect(band).toEqual(verdict.spread);
		if (band) expect(band.low <= (verdict.winRate ? 0.5 : 0)).toBe(true);
	}
	expect(
		originalItselfOf(shop.records, itself?.setup ?? ({} as never))?.n,
	).toBe(itself?.n);
});
