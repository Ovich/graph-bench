// The original opened (runs-cases-waves#D8): its replays and its judging a wave, as a version's; its cases with the pair
// each was judged on, then the replay left over.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import type { ComparisonDetail, PairDetail } from "@graph-bench/contracts";
import {
	replayPairResponse,
	versionReplaysResponse,
} from "../instance/comparison-route";
import { Overview } from "./overview";
import { FILE, MODEL, type Shop, shopWith } from "./shop.fixture";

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
	const { pairs, cases: there, comparison } = await opened(shop);
	const cases = there.filter((each) => each.pairs);
	expect([cases.length, there.length]).toEqual([6, 12]);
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
	// side by side it has no other, nor any answer to come
	expect(left?.readings).toEqual([
		{ reading: "says when", grader: "pairwise" },
		{ reading: "kind", grader: "pairwise" },
		{ reading: "length", grader: "programmatic", a: 1 },
	]);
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
	expect(alone.b).toBeUndefined();
	expect(alone.judgements).toMatchObject([
		{ reading: "length", side: "a", value: 1 },
	]);
	// a check alone looked at it: no judge was shown a text
	expect(alone.read).toEqual({ a: [], b: [] });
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

/** The experiment opened, nothing played yet: its questions asked, or none. */
const openedOnNothing = async (file: string) => {
	const shop = shopWith({ conversations: 1 });
	open.push(shop);
	shop.write(file.replace("  cases: { from: recording:1 }\n", ""));
	await shop.start();
	return shop;
};
const FACTS = FILE.replace(
	"    kind:",
	"    facts: { yes or no: Does it promise only what it can keep? }\n    kind:",
);
const NO_QUESTION = `person:
  see: Customers learn when their order arrives
  work_on: shop/write
agent:
  may pay for: [${MODEL}]
  safe to replay: [write]
`;
/** The rows of each case, by the replays in them. */
const rowsOf = ({ cases, pairs }: ComparisonDetail) =>
	cases.map((shown) =>
		pairs.flatMap((each) => (each.case === shown.case ? [each.replays] : [])),
	);
const nextToCome = (shop: Shop) =>
	Overview.of(shop.records).experiments[0]?.nextToCome;

test("opened from start: no case, then each as it is played, in the order they came, with where it was recorded", async () => {
	const shop = await openedOnNothing(FILE);
	const none = await opened(shop);
	expect([none.a, none.b, none.cases, none.pairs]).toEqual([
		"original",
		"original",
		[],
		[],
	]);
	expect([none.comparison, none.answers]).toEqual([undefined, undefined]);
	shop.record(2);
	const { cases, pairs } = await opened(shop);
	// the last of them is recorded first
	expect(cases.map((each) => each.case)).toEqual(["r3", "r2"]);
	expect(cases.map(({ recorded }) => recorded?.opens)).toEqual([
		"question of r3",
		"question of r2",
	]);
	expect(cases.map((each) => each.pairs)).toEqual([0, 0]);
	expect(pairs).toEqual([]);
	expect(nextToCome(shop)).toBeUndefined();
});

test("its rows are the same from the first replay asked to the last answer, one no line asked for beside them", async () => {
	const shop = await openedOnNothing(FILE);
	shop.record(3);
	const seen: ComparisonDetail[] = [];
	shop.ways.onReplay = async (id) => {
		if (id.endsWith("/2")) seen.push(await opened(shop));
	};
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	await shop.tryIt("original", { cases: "2" });
	const [replaying] = seen;
	const waiting = await opened(shop);
	expect(replaying && rowsOf(replaying)).toEqual(rowsOf(waiting));
	expect(
		rowsOf(waiting).toSorted((one, other) => one.length - other.length),
	).toEqual([[], [[1, 2], [3]], [[1, 2], [3]]]);
	expect(replaying?.pairs.some(({ toReplay }) => toReplay)).toBe(true);
	expect(waiting.pairs.some(({ toReplay }) => toReplay)).toBe(false);
	const [together, left] = waiting.pairs;
	// the check asks nobody: its answers are there before the judges'
	const pendingOn = (reading: string) =>
		together?.readings.find((each) => each.reading === reading)?.pending;
	expect(["says when", "kind", "length"].map(pendingOn)).toEqual([
		true,
		true,
		undefined,
	]);
	expect(Object.keys(waiting.answers ?? {})).toEqual(["length"]);
	expect(left?.readings).toEqual([
		{ reading: "says when", grader: "pairwise" },
		{ reading: "kind", grader: "pairwise" },
		{ reading: "length", grader: "programmatic", a: 1 },
	]);
	expect(nextToCome(shop)).toBeUndefined();
	shop.ways.wait = { pollMs: 5, takenMs: 4_000, answerMs: 4_000 };
	await shop.judged(shop.tryIt("original"));
	const judged = await opened(shop);
	expect(rowsOf(judged)).toEqual(rowsOf(waiting));
	expect(judged.pairs.map(({ id }) => id)).toEqual(
		waiting.pairs.map(({ id }) => id),
	);
	expect(nextToCome(shop)).toBe("v1");
});

test("judged, then a case more whose judging stopped half way: v1 is not said to be next before it is over", async () => {
	const shop = await openedOnNothing(FILE);
	shop.record(1);
	await shop.judged(shop.tryIt("original", { cases: "1" }));
	expect(nextToCome(shop)).toBe("v1");
	shop.record(1);
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	await shop.tryIt("original", { cases: "2" });
	expect(shop.records.comparisons.of(1).length).toBeGreaterThan(1);
	expect(nextToCome(shop)).toBeUndefined();
});

test("no question yet: its replays two and two, nothing to answer on them; what comes next once they are in", async () => {
	const shop = await openedOnNothing(NO_QUESTION);
	shop.record(1);
	await shop.tryIt("original", { cases: "1" });
	const { pairs, answers, cases } = await opened(shop);
	expect(pairs.map(({ id, replays }) => [id, replays])).toEqual([
		["p1", [1, 2]],
		["p3", [3]],
	]);
	expect(pairs.flatMap(({ readings }) => readings)).toEqual([]);
	expect([answers, cases[0]?.deltas]).toEqual([undefined, []]);
	expect(nextToCome(shop)).toBe("v1");
	// a link to its second replay from before two were read together
	for (const id of ["p1", "p2"]) {
		const { id: found, a, b, judgements } = await pairOpened(shop, id);
		expect([found, a?.id, b?.id, judgements]).toEqual([
			"p1",
			"exp:1/r2/original/1",
			"exp:1/r2/original/2",
			[],
		]);
	}
	const left = await pairOpened(shop, "p3");
	expect([left.a?.id, left.b]).toEqual(["exp:1/r2/original/3", undefined]);
	const gone = await replayPairResponse(shop.records, "1", "original", "p9");
	expect(gone.status).toBe(404);
});

test("replays added: the pairs there keep their names, the one left over takes the next beside it", async () => {
	const shop = await openedOnNothing(NO_QUESTION);
	shop.record(1);
	await shop.tryIt("original", { cases: "1" });
	await shop.tryIt("original", { replays: "10" });
	const { pairs } = await opened(shop);
	expect(pairs.map(({ id, replays }) => [id, replays])).toEqual([
		["p1", [1, 2]],
		["p3", [3, 4]],
		["p5", [5, 6]],
		["p7", [7, 8]],
		["p9", [9, 10]],
	]);
});

test("what it answered alone, from the first case on: yeses, checks passed and grades, each replay once; none on a question side by side", async () => {
	const shop = await openedOnNothing(FACTS);
	shop.record(1);
	await shop.judged(shop.tryIt("original", { cases: "1" }));
	const { answers = {}, comparison } = await opened(shop);
	const grader = new Map(
		comparison?.verdicts.map((each) => [each.reading, each.grader]),
	);
	expect(answers.facts).toEqual({ yes: 3, of: 3 });
	for (const [name, by] of grader)
		expect([name, name in answers]).toEqual([name, by !== "pairwise"]);
	expect(Object.values(answers).every(({ of }) => of === 3)).toBe(true);
	expect(comparison?.verdicts.some(({ spread }) => spread)).toBe(false);
});

test("D26: judged against itself from the first case, one picked by name too; cases and replays added, only the new ones are asked", async () => {
	const shop = shopWith();
	open.push(shop);
	shop.write(FACTS);
	await shop.start();
	/** How many answers a line had the judges give. */
	const askedBy = async (flags: Record<string, string>) => {
		const [answer, given] = await Promise.all([
			shop.tryIt("original", flags),
			shop.judging(),
		]);
		expect(answer.exit).toBe(0);
		return shop.records.comparisons
			.of(1)
			.flatMap(({ setup }) => setup.files)
			.filter(({ path }) => given.includes(path))
			.reduce((sum, { items }) => sum + items.length, 0);
	};
	// two questions side by side, each way round; on a yes or no, two replays read twice and the third once; the check asks nobody
	expect(await askedBy({ cases: "r12" })).toBe(9);
	const { comparison, pairs } = await opened(shop);
	expect(comparison?.verdicts.map(({ reading }) => reading)).toHaveLength(4);
	expect(pairs.map(({ readings }) => readings.length)).toEqual([4, 4]);
	expect(nextToCome(shop)).toBe("v1");
	expect(await askedBy({ cases: "2" })).toBe(9);
	expect(await askedBy({ cases: "7" })).toBe(45);
	// the third beside a fourth, and a fifth left over
	expect(await askedBy({ cases: "1", replays: "5" })).toBe(8);
});

test("D29: its third replay is judged by itself with the others; a version beside it asks nothing again about the original's replays", async () => {
	const shop = await openedOnNothing(FACTS);
	shop.record(2);
	await shop.judged(shop.tryIt("original", { cases: "2" }));
	const { pairs } = await opened(shop);
	const factsOn = ({ readings }: (typeof pairs)[number]) =>
		readings.find(({ reading }) => reading === "facts");
	expect(pairs.map(factsOn)).toEqual([
		{ reading: "facts", grader: "yes or no", a: 1, b: 1 },
		{ reading: "facts", grader: "yes or no", a: 1 },
		{ reading: "facts", grader: "yes or no", a: 1, b: 1 },
		{ reading: "facts", grader: "yes or no", a: 1 },
	]);
	const third = await pairOpened(shop, pairs[1]?.id ?? "");
	expect(third.read).toMatchObject({ a: [{ readings: ["facts"] }], b: [] });
	expect(third.judgements).toContainEqual(
		expect.objectContaining({ reading: "facts", side: "a", value: 1 }),
	);
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday it comes, sir")));
	const comparisons = shop.records.comparisons.of(1);
	expect(comparisons.map(({ setup }) => setup.b)).toEqual(["original", "v1"]);
	const askedOnce = comparisons
		.flatMap(({ setup }) => setup.files)
		.flatMap((file) =>
			file.grader === "single" && !file.reused && !file.again
				? file.items.flatMap(({ samples }) => samples)
				: [],
		);
	expect(askedOnce.filter((id) => id.includes("/original/"))).toHaveLength(6);
	expect(new Set(askedOnce).size).toBe(askedOnce.length);
	expect(askedOnce).toHaveLength(12);
});
