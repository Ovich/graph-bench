// V5-6 (T16): the report finish writes and the judges' folder name an experiment's versions as `show` and the page do, in
// its own numbering, and the experiment by its address.
import { expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FILE, shopWith } from "./shop.fixture";

// git runs several times a version
setDefaultTimeout(60_000);

/** A second experiment with one version tried: kept as v2, its own v1. */
async function secondTried() {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const first = shop.worktree("a", "Monday it comes, thank you");
	await shop.judged(shop.tryIt(first));
	await shop.judged(shop.confirm(first));
	const other = join(shop.folder, "other.yaml");
	writeFileSync(other, FILE);
	await shop.judged(shop.start({}, other));
	const second = shop.worktree("b", "it comes Monday, thanks");
	await shop.judged(shop.tryIt(second));
	const report = () =>
		readFileSync(join(shop.folder, "other.report.md"), "utf8");
	return { shop, second, report };
}

test("a second experiment's report and comparison.md say its v1, never the kept v2", async () => {
	const { shop, second, report } = await secondTried();
	await shop.judged(shop.confirm(second));
	expect(report()).not.toMatch(/\bv2\b/);
	expect(report()).toMatch(/\*\*v1\b/);
	// the original against itself measures the noise; the others name the version
	const comparisons = shop.records.comparisons
		.of(2)
		.filter(({ setup }) => setup.a !== setup.b);
	expect(comparisons.length).toBeGreaterThan(0);
	for (const { setup } of comparisons) {
		const head = readFileSync(join(setup.folder, "comparison.md"), "utf8");
		expect(head).not.toMatch(/\bv2\b/);
		expect(head).toMatch(/ against v1,/);
	}
});

test("a second experiment ended with nothing confirmed: its report heads exp:2 and lists its v1", async () => {
	const { shop, report } = await secondTried();
	await shop.finish();
	expect(report()).toContain("exp:2, worked on");
	expect(report()).not.toMatch(/\bv2\b/);
	expect(report()).toMatch(/- v1\b/);
});
