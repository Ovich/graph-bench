// The original opened (runs-cases-waves#D8): its replays and its judging a wave, as a version's; its cases with the pair
// each was judged on, then the replay left over.
import { Database } from "bun:sqlite";
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
	ComparisonDetail,
	OverviewExperiment,
	PairDetail,
} from "@graph-bench/contracts";
import { Compare } from "../compare";
import {
	replayPairResponse,
	versionReplaysResponse,
} from "../page/experiment-detail";
import { Overview } from "./reading/overview";
import type { ReplaySender } from "./replays";
import { answerAsPanel, FILE, type Shop, shopWith } from "./shop.fixture";
import { Work } from "./work";

setDefaultTimeout(60_000);

/** The page's line, loaded by its path: this package's typecheck stays its own. */
const { goingOnIn } = (await import(
	join(import.meta.dir, "../../../page/src/experiment/now-line.tsx")
)) as {
	goingOnIn: (
		experiment: OverviewExperiment,
	) => { what: string; far: string } | undefined;
};

const open: Shop[] = [];
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});
/** The records as they stand on disk now: what a bench killed here leaves. */
const asKept = ({ records }: Shop): Buffer => {
	const file = new Database(
		join(records.project.recordsFolder, "records.sqlite"),
		{ readonly: true },
	);
	try {
		return file.serialize();
	} finally {
		file.close();
	}
};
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

/** The experiment opened, no case yet: its questions asked, or none. */
const openedOnNothing = async (file: string) => {
	const shop = shopWith({ conversations: 0 });
	open.push(shop);
	shop.write(file);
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
  cases: {}
  safe to replay: [write]
`;
/** The original alone, judged on so many cases of six there are. */
const triedOriginalOn = async (cases: number) => {
	const shop = await openedOnNothing(FILE);
	shop.record(6);
	await shop.judged(shop.tryIt("original", { cases: String(cases) }));
	return shop;
};
/** The rows of each case, by the replays in them. */
const rowsOf = ({ cases, pairs }: ComparisonDetail) =>
	cases.map((shown) =>
		pairs.flatMap((each) => (each.case === shown.case ? [each.replays] : [])),
	);
const nextToCome = (shop: Shop) =>
	Overview.of(shop.records).experiments[0]?.nextToCome;

test("opened from start: no case, then each the file lists, in its order, with where it was recorded", async () => {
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
	await shop.start();
	const { cases, pairs } = await opened(shop);
	expect(cases.map((each) => each.case)).toEqual(["r1", "r2"]);
	expect(cases.map(({ recorded }) => recorded?.opens)).toEqual([
		"question of r1",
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

test("judged on a few cases, then the bench killed partway through more: no v1 next, its stage says stopped and what is in", async () => {
	const shop = await triedOriginalOn(2);
	expect(nextToCome(shop)).toBe("v1");
	let sent = 0;
	const ended = Promise.withResolvers<void>();
	const { sender } = shop.ways;
	shop.ways.sender = (its, through) => {
		const made = sender?.(its, through) as ReplaySender;
		return {
			...made,
			replay: async (...asked) => {
				if (sent++ >= 4) await ended.promise;
				return made.replay(...asked);
			},
		};
	};
	const line = shop.tryIt("original", { cases: "6" });
	const inNow = () =>
		shop.records.experiments
			.held(1)
			.filter(({ version }) => version === "original").length;
	while (inNow() < 10) await Bun.sleep(5);
	const killed = asKept(shop);
	// this process lives on: its line ends before its records close
	Work.stop(shop.records);
	ended.resolve();
	await line;
	await Promise.all(Work.outNow(shop.records).map(({ back }) => back));
	shop.reopened((file) => writeFileSync(file, killed));
	shop.records.now.clear();
	const [experiment] = Overview.of(shop.records).experiments;
	expect(experiment?.nextToCome).toBeUndefined();
	expect(experiment?.stage).toMatchObject({ at: 1, done: 10, of: 18 });
	expect(experiment?.stage?.words).toEndWith(", stopped");
	// the page's line, from that same reading
	expect(experiment && goingOnIn(experiment)).toMatchObject({
		what: "Next: the original's other 8 replays",
		far: "10 of 18 are in, nothing runs now.",
	});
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
			"exp:1/r1/original/1",
			"exp:1/r1/original/2",
			[],
		]);
	}
	const left = await pairOpened(shop, "p3");
	expect([left.a?.id, left.b]).toEqual(["exp:1/r1/original/3", undefined]);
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

test("at every moment of the original's replays and of its judging, what its rows count adds up to its line's own number (D39)", async () => {
	const shop = shopWith({ conversations: 3 });
	open.push(shop);
	shop.write(FACTS);
	await shop.start();
	const counts = { in: new Set<number>(), judged: new Set<number>() };
	const halves = new Set<string>();
	const read = async () => {
		const stage = originalSeen(shop)?.stage;
		if (!stage) return;
		const { pairs } = await opened(shop);
		for (const { oneOfTwo } of pairs) if (oneOfTwo) halves.add(oneOfTwo);
		const countOf = (
			half: "in" | "judged",
			isWhole: (row: (typeof pairs)[number]) => boolean,
		) =>
			pairs.reduce(
				(sum, row) =>
					sum +
					(row.oneOfTwo === half
						? 1
						: isWhole(row)
							? (row.replays?.length ?? 0)
							: 0),
				0,
			);
		const doneAt = (box: number) =>
			stage.at === box
				? stage.done
				: stage.times?.find(({ at }) => at === box)?.done;
		const isIn = countOf("in", ({ toReplay }) => !toReplay);
		expect(isIn).toBe(doneAt(1) ?? 0);
		counts.in.add(isIn);
		if (stage.at !== 3) return;
		const judged = countOf(
			"judged",
			({ readings }) => !readings.some(({ pending }) => pending),
		);
		expect(judged).toBe(stage.done ?? 0);
		counts.judged.add(judged);
	};
	const reads: Promise<void>[] = [];
	shop.ways.onReplay = () => reads.push(read());
	let isOver = false;
	const line = shop.tryIt("original", { cases: "3" }).finally(() => {
		isOver = true;
	});
	while (!isOver) {
		reads.push(read());
		const { n = 0 } = shop.records.experiments.running() ?? {};
		// those on one replay by itself last: then one of two is judged before the other
		const files = Compare.filesToJudge(shop.records, n).toSorted(
			(one, other) =>
				Number(one.includes("facts")) - Number(other.includes("facts")),
		);
		for (const path of files) {
			answerAsPanel(shop.records, path);
			// handed in an answer at a time
			const answers = path.replace(/\.txt$/, ".jsonl");
			const lines = readFileSync(answers, "utf8").trim().split("\n");
			for (const at of lines.keys()) {
				writeFileSync(answers, lines.slice(0, at + 1).join("\n"));
				Compare.readJudgesNow(shop.records);
				reads.push(read());
			}
		}
		await Bun.sleep(5);
	}
	await line;
	reads.push(read());
	await Promise.all(reads);
	expect([...halves].sort()).toEqual(["in", "judged"]);
	expect([counts.in.has(9), counts.judged.has(9)]).toEqual([true, true]);
});

/** Every square of every version, read at each moment: 0 no replay, 1 in work, 2 judged. */
const STANDS = {
	"not tried": 0,
	"not judged": 0,
	"in this wave": 1,
	replayed: 1,
	"partly replayed": 1,
	judged: 2,
	"in another comparison": 2,
};

test("over a whole first experiment each case's square goes from no replay to in work to judged, never back: with no rubric yet, with no judge there, through a second wave (D37)", async () => {
	const shop = await openedOnNothing(
		FACTS.replace(/ {2}better:.*(?= {2}safe to replay)/s, ""),
	);
	shop.record(5);
	const squares = new Map<string, number[]>();
	const words = new Set<string>();
	/** How many replays of v1 are in, of those asked, on the last case, at each moment one is to come. */
	const fills: string[] = [];
	const read = () => {
		const [experiment] = Overview.of(shop.records).experiments;
		for (const { name, stands = [], replaysIn } of experiment?.versions ?? []) {
			// told while a replay is to come, a place a case
			expect(replaysIn?.length).toBe(
				stands.includes("in this wave") ? stands.length : undefined,
			);
			for (const [at, stand] of stands.entries()) {
				const filled = replaysIn?.[at];
				if (name === "v1" && filled && stand === "in this wave")
					fills.push(`${at}: ${filled.in} of ${filled.of}`);
				words.add(`${name} ${stand}`);
				const its = `${name} ${experiment?.everyCase?.[at]?.case}`;
				squares.set(its, [...(squares.get(its) ?? []), STANDS[stand]]);
			}
		}
	};
	const through = async (line: Promise<unknown>) => {
		const watching = setInterval(read, 1);
		try {
			await line;
		} finally {
			clearInterval(watching);
		}
		read();
	};
	shop.ways.onReplay = read;
	const judges = shop.ways.wait;
	await through(shop.tryIt("original", { cases: "2" }));
	expect(words).toContain("original replayed");
	shop.write(FACTS);
	await through(shop.judged(shop.tryIt("original", { cases: "2" })));
	const made = shop.worktree("a", "Monday it comes, thank you");
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 200 };
	await through(shop.tryIt(made, { cases: "2" }));
	expect(words).toContain("v1 replayed");
	shop.ways.wait = judges;
	await through(shop.judged(shop.tryIt("v1", { cases: "2" })));
	await through(shop.judged(shop.tryIt("v1", { cases: "4" })));
	// the third case, brought in by the second wave: it fills a replay at a time
	expect([...new Set(fills.filter((each) => each.startsWith("2: ")))]).toEqual([
		"2: 0 of 3",
		"2: 1 of 3",
		"2: 2 of 3",
	]);
	const back = [...squares].filter(([, its]) =>
		its.some((each, at) => at > 0 && each < (its[at - 1] ?? 0)),
	);
	expect(back).toEqual([]);
	expect([...squares.values()].filter((its) => its.at(-1) === 2).length).toBe(
		8,
	);
});
