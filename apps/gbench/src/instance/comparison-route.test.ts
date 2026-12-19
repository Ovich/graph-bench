// What the page reads of a version before any judge was asked: its replays beside the original's, case by case, and one
// of them whole; then the same version by its comparison, the same outputs with what was said of them.
import { expect, test } from "bun:test";
import type { ComparisonDetail, PairDetail } from "@graph-bench/contracts";
import { shopWith } from "../experiment/shop.fixture";
import {
	comparisonDetailResponse,
	pairDetailResponse,
	replayPairResponse,
	versionReplaysResponse,
} from "./comparison-route";

const outputOf = (side: PairDetail["a"]) => side?.nodes[0]?.output;

test("a version replayed and not judged: its cases and both outputs, no result; judged, the same with them", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const made = shop.worktree("a", "Monday it comes, thank you");
	expect(versionReplaysResponse(shop.records, "1", "v2").status).toBe(404);
	await shop.tryIt(made, { until: "replays" });

	const read = async () =>
		(await versionReplaysResponse(
			shop.records,
			"1",
			"v2",
		).json()) as ComparisonDetail;
	const detail = await read();
	expect(detail).toMatchObject({ a: "original", b: "v2" });
	expect(detail.comparison).toBeUndefined();
	expect(detail.versions.b?.why).toBe("it says: Monday it comes, thank you");
	expect(detail.node?.name).toBe("write");
	expect(detail.cases.map((each) => each.case).sort()).toEqual(
		shop.cases().sort(),
	);
	expect(detail.conversations).toBe(shop.cases().length);
	expect(detail.pairs.every((each) => !each.readings.length)).toBe(true);
	expect(new Set(detail.pairs.map(({ id }) => id)).size).toBe(
		detail.pairs.length,
	);

	const [first] = detail.pairs;
	const pair = (await replayPairResponse(
		shop.records,
		"1",
		"v2",
		first?.id,
	).json()) as PairDetail;
	expect(pair.case).toBe(first?.case as string);
	expect(outputOf(pair.a)).toContain("thank you, it comes Monday");
	expect(outputOf(pair.b)).toContain("Monday it comes, thank you");
	expect(pair.judgements).toEqual([]);
	expect(replayPairResponse(shop.records, "1", "v2", "p99").status).toBe(404);
	expect(versionReplaysResponse(shop.records, "1", "v9").status).toBe(404);

	await shop.judged(shop.tryIt(made));
	const [last] = shop.records.comparisons.newest(1);
	const judged = (await comparisonDetailResponse(
		shop.records,
		`${last?.n}`,
	).json()) as ComparisonDetail;
	expect(judged).toMatchObject({ a: "original", b: "v2" });
	expect(judged.comparison?.verdicts.length).toBeGreaterThan(0);
	expect(judged.conversations).toBe(detail.conversations);
	// a pair is named the same in both, and holds the same two outputs
	const named = ({ pairs }: ComparisonDetail) =>
		pairs.map((each) => `${each.id} ${each.case}`);
	expect(named(judged)).toEqual(named(detail));
	const same = (await pairDetailResponse(
		shop.records,
		`${last?.n}`,
		first?.id,
	).json()) as PairDetail;
	expect([same.a?.id, same.b?.id]).toEqual([pair.a?.id, pair.b?.id]);
	expect(same.judgements.length).toBeGreaterThan(0);
});
