// What a further wave of a version leaves as it was, and what the boxes count while it works (S10.10): a pair's name, the
// judgments so far, the original's own replays, the start.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import type { ComparisonDetail } from "@graph-bench/contracts";
import {
	comparisonDetailResponse,
	versionReplaysResponse,
} from "../instance/comparison-route";
import { Overview } from "./overview";
import { type Shop, shopWith } from "./shop.fixture";

setDefaultTimeout(60_000);

const SOONER = "Monday it comes, thank you";

const open: Shop[] = [];
const started = async (made: Parameters<typeof shopWith>[0] = {}) => {
	const shop = shopWith(made);
	open.push(shop);
	await shop.start();
	return shop;
};
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});
const versionSeen = (shop: Shop, name: string) =>
	Overview.experimentsOf(shop.records)[0]?.versions.find(
		(each) => each.name === name,
	);
const NO_JUDGE = { pollMs: 5, takenMs: 100, answerMs: 60_000 };

/** The pairs a version's address opens, by name: its case and its place in it. */
async function pairsNamed(shop: Shop, address: "replays" | "comparison") {
	const answer =
		address === "replays"
			? versionReplaysResponse(shop.records, "1", "v1")
			: comparisonDetailResponse(
					shop.records,
					String(versionSeen(shop, "v1")?.result),
				);
	const { pairs } = (await answer.json()) as ComparisonDetail;
	const byCase = Map.groupBy(pairs, (each) => each.case);
	return Object.fromEntries(
		pairs.map((each) => [
			each.id,
			`${each.case}/${byCase.get(each.case)?.indexOf(each)}`,
		]),
	);
}

test("a pair keeps its name for good: more cases, then more replays, take the next numbers", async () => {
	const shop = await started();
	const made = shop.worktree("a", SOONER);
	// by name they come after those drawn next
	await shop.judged(shop.tryIt(made, { cases: "r8,r9", replays: "2" }));
	const first = await pairsNamed(shop, "comparison");
	expect(Object.keys(first)).toEqual(["p1", "p2", "p3", "p4"]);
	expect(await pairsNamed(shop, "replays")).toEqual(first);
	for (const [cases, replays, last] of [
		["4", "2", 12],
		["r8", "3", 13],
	] as const) {
		const before = await pairsNamed(shop, "comparison");
		const judges = shop.ways.wait;
		shop.ways.wait = NO_JUDGE;
		await shop.tryIt("v1", { cases, replays });
		const coming = await pairsNamed(shop, "comparison");
		expect(coming).toMatchObject(before);
		expect(Object.keys(coming)).toHaveLength(last);
		shop.ways.wait = judges;
		await shop.judged(shop.tryIt("v1", { cases, replays }));
		const after = await pairsNamed(shop, "comparison");
		expect(after).toEqual(coming);
		expect(await pairsNamed(shop, "replays")).toEqual(after);
		expect(Object.keys(after).sort()).toEqual(
			Array.from({ length: last }, (_, at) => `p${at + 1}`).sort(),
		);
	}
});
