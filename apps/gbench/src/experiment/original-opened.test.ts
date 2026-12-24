// The original opened (runs-cases-waves#D8): its replays and its judging a wave, as a version's; its cases with the pair
// each was judged on, then the replay left over.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import type { ComparisonDetail, PairDetail } from "@graph-bench/contracts";
import {
	replayPairResponse,
	versionReplaysResponse,
} from "../instance/comparison-route";
import { Overview } from "./overview";
import { type Shop, shopWith } from "./shop.fixture";

setDefaultTimeout(60_000);

const open: Shop[] = [];
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});
const triedOn = async (...counts: string[]) => {
	const shop = shopWith();
	open.push(shop);
	await shop.start();
	const made = shop.worktree("a", "Monday it comes, thank you");
	for (const [at, cases] of counts.entries())
		await shop.judged(shop.tryIt(at ? "v1" : made, { cases }));
	return shop;
};
const originalSeen = (shop: Shop) =>
	Overview.experimentsOf(shop.records)[0]?.versions.find(
		({ original }) => original,
	);
const opened = async (shop: Shop) =>
	(await versionReplaysResponse(
		shop.records,
		"1",
		"original",
	).json()) as ComparisonDetail;
const pairOpened = async (shop: Shop, id: string) =>
	(await (
		await replayPairResponse(shop.records, "1", "original", id)
	).json()) as PairDetail;

test("the original has the waves of what is judged against it, its replays and its judging in each", async () => {
	const shop = await triedOn("6", "10");
	const { waves = [], stage } = originalSeen(shop) ?? {};
	expect(waves.map((added) => added.length)).toEqual([6, 4]);
	expect(waves.flat().every(({ from, to }) => from === 0 && to === 3)).toBe(
		true,
	);
	const wavesAt = (box: number) =>
		stage?.times?.find(({ at }) => at === box)?.waves;
	expect(wavesAt(1)).toEqual([
		{ done: 18, of: 18 },
		{ done: 12, of: 12 },
	]);
	const judging = wavesAt(3) ?? [];
	expect(judging).toHaveLength(2);
	for (const { done, of } of judging)
		expect([done > 0, done]).toEqual([true, of]);
	// one pair a case, each asked the same: as many judgments a case in both
	expect((judging[0]?.of ?? 0) / 6).toBe((judging[1]?.of ?? 0) / 4);
});

test("a case the original was judged on: the pair with its answers and its difference, then the replay left over", async () => {
	const shop = await triedOn("6");
	const { pairs, cases, comparison } = await opened(shop);
	const questions = comparison?.verdicts.map(({ reading }) => reading) ?? [];
	expect(questions.length).toBeGreaterThan(0);
	const [first, left, next] = cases.flatMap((shown) =>
		pairs.filter((each) => each.case === shown.case),
	);
	expect(pairs.map(({ replays }) => replays)).toEqual(
		cases.flatMap(() => [[1, 2], [3]]),
	);
	expect([first?.id, left?.id, next?.id]).toEqual(["p1", "p3", "p4"]);
	expect(first?.readings.map(({ reading }) => reading)).toEqual(questions);
	expect(first?.readings.some(({ pending }) => pending)).toBe(false);
	expect(left?.readings).toEqual([]);
	for (const { deltas } of cases)
		expect(deltas.map(({ reading }) => reading)).toEqual(questions);
	const judged = await pairOpened(shop, "p1");
	expect([judged.a?.id, judged.b?.id]).toEqual(
		[1, 2].map((k) => `exp:1/${first?.case}/original/${k}`),
	);
	expect(judged.judgements.length).toBeGreaterThan(0);
	expect(judged.read?.b.length).toBeGreaterThan(0);
	const alone = await pairOpened(shop, "p3");
	expect(alone.a?.id).toBe(`exp:1/${first?.case}/original/3`);
	expect([alone.b, alone.judgements]).toEqual([undefined, []]);
});

test("while a later wave is judged, its cases of the original are with their judges and the first ones keep their answers", async () => {
	const shop = await triedOn("6");
	const before = await opened(shop);
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	await shop.tryIt("v1", { cases: "10" });
	const { pairs } = await opened(shop);
	const judgedBefore = new Set(before.pairs.map((each) => each.case));
	const together = pairs.filter(({ replays }) => replays?.length === 2);
	expect(together).toHaveLength(10);
	for (const row of together)
		expect(row.readings.some(({ pending }) => pending)).toBe(
			!judgedBefore.has(row.case),
		);
});

test("under six conversations the original isn't judged: a row a replay", async () => {
	const shop = await triedOn("3");
	const { pairs, cases } = await opened(shop);
	expect(pairs.map(({ replays }) => replays)).toEqual(
		cases.flatMap(() => [[1], [2], [3]]),
	);
	expect(pairs.every(({ readings }) => readings.length === 0)).toBe(true);
	expect(cases.every(({ deltas }) => deltas.length === 0)).toBe(true);
});
