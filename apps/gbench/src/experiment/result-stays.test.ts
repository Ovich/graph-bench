// A result stays until the next one is there, and what stopped a version stays until it goes through (V1-4, V1-6, V1-7,
// V1-12); with the times and counts the page's head and boxes say.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
	ComparisonDetail,
	OverviewComparison,
} from "@graph-bench/contracts";
import { Compare } from "../compare";
import { showComparisonAnswer } from "../compare/comparison-show";
import { git } from "../lib/git-fixture";
import {
	comparisonDetailResponse,
	versionReplaysResponse,
} from "../page/experiment-detail";
import { ReplayEnded } from "../replay";
import { Overview } from "./reading/overview";
import { answerAsPanel, FILE, type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

setDefaultTimeout(60_000);

const SOONER = "Monday it comes, thank you";
const LATER = "it comes, thank you, on a Monday";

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

const seen = (shop: Shop) => {
	const [shown] = Overview.experimentsOf(shop.records);
	if (!shown) throw new Error("no experiment shown");
	return shown;
};
const versionSeen = (shop: Shop, name: string) =>
	seen(shop).versions.find((each) => each.name === name);
/** How many of its squares stand as judged, and as in the wave at work. */
const coverOf = (shop: Shop, name: string) => {
	const stands =
		Overview.of(shop.records).experiments[0]?.versions.find(
			(each) => each.name === name,
		)?.stands ?? [];
	const of = (stand: string) => stands.filter((each) => each === stand).length;
	return {
		judged: of("judged"),
		running: of("in this wave") + of("replayed"),
	};
};
const show = (shop: Shop, typed: string) =>
	showExperiment(shop.context, {
		verb: "show",
		args: [typed],
		flags: {},
		folder: shop.folder,
	}).text;
const detailOf = async (shop: Shop, n: number) =>
	(await comparisonDetailResponse(
		shop.records,
		String(n),
	).json()) as ComparisonDetail;

/** Asked at each replay sent and each moment of the judging, until the line ends. */
async function watched(
	shop: Shop,
	line: () => Promise<unknown>,
	ask: () => void,
) {
	shop.ways.onReplay = ask;
	const watching = setInterval(ask, 1);
	try {
		await line();
	} finally {
		clearInterval(watching);
		shop.ways.onReplay = () => {};
	}
}

test("V1-4: while a new wave is replayed the version keeps its last result; while it is judged, each criterion goes on from there as its answers come in", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "6" }));
	const before = versionSeen(shop, "v1")?.result as number;
	const [comparison] = seen(shop).comparisons;
	expect(comparison?.n).toBe(before);
	const verdictsBefore = show(shop, "v1").match(/^ {2}better .*$/m)?.[0];
	expect(verdictsBefore).toBeDefined();
	const doings = new Set<string>();
	const covers: number[] = [];
	const kept = new Set<string>();
	const rows = new Set<number>();
	const details: Promise<ComparisonDetail>[] = [];
	await watched(
		shop,
		() => shop.judged(shop.tryIt("v1", { cases: "10" })),
		() => {
			const version = versionSeen(shop, "v1");
			if (!version?.progress) return;
			doings.add(version.progress.doing);
			expect(version.unjudged).toBeUndefined();
			kept.add(JSON.stringify([version.result, seen(shop).comparisons]));
			// D33: the four the line runs, whichever are done of them
			expect(version.inRound?.length).toBe(4);
			const { judged, running } = coverOf(shop, "v1");
			expect(judged + running).toBe(10);
			covers.push(judged);
			if (version.result === before) details.push(detailOf(shop, before));
			// show reads the judges' answers in: the last of them there, the new result is
			const shown = show(shop, "v1");
			if (versionSeen(shop, "v1")?.result === before)
				expect(shown).toContain(verdictsBefore as string);
		},
	);
	expect([...doings].sort()).toEqual(["judging", "replaying"]);
	// a case once judged never goes back
	expect(covers).toEqual([...covers].sort((one, other) => one - other));
	expect(covers[0]).toBe(6);
	// as it was, then its own answers on top of those: no criterion's count ever falls, none waits for the last judge file
	const [first, ...then] = [...kept].map(
		(each) => JSON.parse(each) as [number, OverviewComparison[]],
	);
	expect(first).toEqual([before, [comparison as OverviewComparison]]);
	const casesOn = (reading: string) =>
		then.map(
			([, [its]]) =>
				its?.verdicts.find((each) => each.reading === reading)?.cases ?? 0,
		);
	const read = ["says when", "kind"].map(casesOn);
	for (const counts of read) {
		expect(counts).toEqual(counts.toSorted((one, other) => one - other));
		expect(counts[0]).toBe(6);
	}
	for (const [n, its] of then) expect(its.map((each) => each.n)).toEqual([n]);
	for (const { comparison: read, pairs } of await Promise.all(details)) {
		expect(
			read?.verdicts.every(({ standing }) => standing !== "not judged yet"),
		).toBe(true);
		rows.add(pairs.length);
	}
	// the wave's own, to come, are rows beside those judged
	expect([...rows]).toEqual([30]);
	expect(comparison?.judgedAt).toBeDefined();
	expect(versionSeen(shop, "v1")?.inRound).toBeUndefined();
	const after = versionSeen(shop, "v1")?.result as number;
	expect(after).toBeGreaterThan(before);
	// whoever has the first one open finds the one that took it on
	expect(seen(shop).comparisons.map(({ n, tookOn }) => [n, tookOn])).toEqual([
		[after, [before]],
	]);
	// and there a pair left open, by the same name on the same two replays
	const pairsOf = (n: number) => shop.records.comparisons.get(n)?.setup.pairs;
	expect(pairsOf(before)?.length).toBe(18);
	expect(pairsOf(after)).toEqual(expect.arrayContaining(pairsOf(before) ?? []));
});

test("a further wave being judged: a criterion counts its cases once its judges answered, the other as before, and each row says its own", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt("original", { cases: "10" }));
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "6" }));
	const line = shop.tryIt("v1", { cases: "10" });
	const toJudge = () => Compare.filesToJudge(shop.records, 1);
	for (let i = 0; i < 500 && !toJudge().length; i++) await Bun.sleep(10);
	const [ofKind, others] = [true, false].map((isKind) =>
		toJudge().filter((path) => path.includes("pairwise-kind") === isKind),
	) as [string[], string[]];
	expect([ofKind.length > 0, others.length > 0]).toEqual([true, true]);
	for (const path of others) answerAsPanel(shop.records, path);
	Compare.readJudgesNow(shop.records);
	const [its] = seen(shop).comparisons;
	expect(its?.n).toBe(versionSeen(shop, "v1")?.result as number);
	expect(its?.judgedAt).toBeUndefined();
	expect(its?.verdicts.map((each) => [each.reading, each.cases])).toEqual([
		["says when", 10],
		["kind", 6],
		["length", 10],
	]);
	const { pairs } = await detailOf(shop, its?.n ?? 0);
	expect(
		["says when", "kind"].map(
			(name) =>
				pairs.filter(({ readings }) =>
					readings.some((each) => each.reading === name && !each.pending),
				).length,
		),
	).toEqual([30, 18]);
	expect(show(shop, "v1")).toMatch(/better .*says when/);
	await shop.judged(line);
	expect(
		seen(shop).comparisons[0]?.verdicts.every(({ cases }) => cases === 10),
	).toBe(true);
});

test("F40: a new wave judged on questions changed since: no case leaves the version's list or the original's, at any moment, on whichever comparison the page still reads", async () => {
	const shop = await started({ conversations: 7 });
	await shop.judged(shop.tryIt("original", { cases: "7" }));
	const made = shop.worktree("a", SOONER);
	await shop.judged(shop.tryIt(made, { cases: "r3" }));
	const before = versionSeen(shop, "v1")?.result as number;
	shop.write(
		FILE.replace(
			"    kind:",
			"    facts: { yes or no: Does it promise only what it can keep? }\n    kind:",
		),
	);
	const reads: Promise<ComparisonDetail>[] = [];
	const originals: Promise<ComparisonDetail>[] = [];
	const read = () => {
		reads.push(detailOf(shop, before));
		originals.push(
			versionReplaysResponse(
				shop.records,
				"1",
				"original",
			).json() as Promise<ComparisonDetail>,
		);
	};
	await watched(
		shop,
		() => shop.judged(shop.tryIt("v1", { cases: "all" })),
		read,
	);
	read();
	expect(versionSeen(shop, "v1")?.result).toBeGreaterThan(before);
	const counted = async (its: typeof reads) => [
		...new Set((await Promise.all(its)).map(({ cases }) => cases.length)),
	];
	expect(await counted(reads)).toEqual([7]);
	expect(await counted(originals)).toEqual([7]);
	// judged by now, on other questions: said so of each, in no count of this one
	const { pairs, conversations, comparison } = await detailOf(shop, before);
	const later = pairs.filter((each) => each.onLaterRubric);
	expect([pairs.length, later.length, conversations]).toEqual([21, 18, 1]);
	expect(later.every(({ readings }) => !readings.length)).toBe(true);
	expect(comparison?.threads).toBe(1);
	const stands =
		Overview.of(shop.records).experiments[0]?.comparisons.find(
			({ n }) => n === before,
		)?.stands ?? [];
	// a box filled for what this one judged alone
	expect(stands.toSorted()).toEqual([
		"judged",
		...Array<string>(6).fill("replayed"),
	] as typeof stands);
	const [other] = pairs.filter((each) => !each.onLaterRubric);
	expect(other?.readings.some(({ pending }) => pending)).toBe(false);
});

test("what was judged stays counted: the rubric changes after two waves, and no version's cases fall, on the page or in show, through the wave judged on it", async () => {
	const shop = await started({ conversations: 7 });
	await shop.judged(shop.tryIt("original", { cases: "7" }));
	const early = shop.worktree("a", SOONER);
	await shop.judged(shop.tryIt(early, { cases: "2" }));
	await shop.judged(shop.tryIt("v1", { cases: "4" }));
	await shop.judged(shop.tryIt(shop.worktree("b", LATER), { cases: "3" }));
	const counts = (name: string) => {
		const its = Overview.of(shop.records).experiments[0]?.versions.find(
			(each) => each.name === name,
		);
		const of = (stand: string) =>
			its?.stands?.filter((each) => each === stand).length ?? 0;
		return {
			judged: of("judged"),
			unjudged: of("not judged") + of("replayed"),
			untried: of("not tried"),
			said: Number(/partial: (\d+) of 7/.exec(show(shop, name))?.[1] ?? 7),
			isEarlier: its?.earlierQuestions === true,
		};
	};
	const v1 = { judged: 4, unjudged: 0, untried: 3, said: 4 };
	const v2 = { judged: 3, unjudged: 0, untried: 4, said: 3 };
	expect(counts("v1")).toEqual({ ...v1, isEarlier: false });
	shop.write(FILE.replace("    kind:", "    facts:"));
	const seenOf: Record<"v1" | "v2", ReturnType<typeof counts>[]> = {
		v1: [],
		v2: [],
	};
	const read = () => {
		seenOf.v1.push(counts("v1"));
		seenOf.v2.push(counts("v2"));
	};
	await watched(
		shop,
		() => shop.judged(shop.tryIt("v2", { cases: "all" })),
		read,
	);
	read();
	// the one no line tried again keeps its count, its rubric said beside it
	expect(seenOf.v1.at(-1)).toEqual({ ...v1, isEarlier: true });
	expect(Math.min(...seenOf.v1.map(({ judged }) => judged))).toBe(4);
	expect(Math.min(...seenOf.v1.map(({ said }) => said))).toBe(4);
	// the one tried again: those at work stand as this wave's, none it was judged on is ever said not judged
	expect(Math.min(...seenOf.v2.map(({ said }) => said))).toBe(v2.said);
	expect(seenOf.v2.at(-1)).toEqual({
		judged: 7,
		unjudged: 0,
		untried: 0,
		said: 7,
		isEarlier: false,
	});
});

test("a criterion put in place of another: the original's page has the new one from the moment its judges are asked, not once they have answered", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "6" }));
	const n = seen(shop).n;
	const readings = async () => {
		const page = (await versionReplaysResponse(
			shop.records,
			String(n),
			"original",
		).json()) as ComparisonDetail;
		return {
			table: page.comparison?.verdicts.map(
				({ reading, standing }) => [reading, standing] as const,
			),
			cells: new Set(
				page.pairs.flatMap((pair) => pair.readings.map((each) => each.reading)),
			),
		};
	};
	expect((await readings()).table?.map(([name]) => name)).toContain("kind");
	shop.write(FILE.replace("    kind:", "    facts:"));
	const isAskedAnew = () =>
		shop.records.comparisons
			.of(n)
			.some(({ setup }) => setup.selfCheck && setup.rubric === 2);
	const during: ReturnType<typeof readings>[] = [];
	await watched(
		shop,
		() => shop.judged(shop.tryIt("v1")),
		() => {
			if (isAskedAnew()) during.push(readings());
		},
	);
	const pages = await Promise.all(during);
	expect(
		pages.some(({ table }) =>
			table?.some(
				([name, standing]) => name === "facts" && standing === "not judged yet",
			),
		),
	).toBe(true);
	for (const { table, cells } of pages) {
		expect(table?.map(([name]) => name)).not.toContain("kind");
		expect(cells).toContain("facts");
		expect(cells).not.toContain("kind");
	}
});

/** By case, where a version stands on it. */
const standsByCase = (shop: Shop, name: string) => {
	const [experiment] = Overview.of(shop.records).experiments;
	const { stands = [] } =
		experiment?.versions.find((each) => each.name === name) ?? {};
	return new Map(
		stands.map((stand, at) => [experiment?.everyCase?.[at]?.case, stand]),
	);
};

test("judged again on a changed rubric, no case added: its figures stay, on the earlier rubric; its squares and its wave count with the line, from none", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "4" }));
	await shop.judged(shop.tryIt("v1", { cases: "6" }));
	const before = versionSeen(shop, "v1")?.result;
	shop.write(FILE.replace("    kind:", "    facts:"));
	const covers: number[] = [];
	const read = () => {
		const version = versionSeen(shop, "v1");
		if (version?.progress?.doing !== "judging") return;
		if (version.result !== before) return;
		expect(version.earlierQuestions).toBe(true);
		expect(version.inRound).toHaveLength(6);
		// what is being asked is there to open, beside what the version came to before
		const listed = Overview.of(shop.records).experiments[0]?.comparisons ?? [];
		const asking = listed.find(({ n }) => n === version.judgedAnew);
		expect(version.judgedAnew).toBeGreaterThan(before ?? 0);
		expect(asking?.verdicts.map(({ reading }) => reading)).toContain("facts");
		expect(listed.some(({ n }) => n === before)).toBe(true);
		const { judged, running } = coverOf(shop, "v1");
		expect(judged + running).toBe(6);
		// a case is three replays of the line's count
		expect(judged * 3).toBeLessThanOrEqual(version.progress.done);
		covers.push(judged);
	};
	await watched(shop, () => shop.judged(shop.tryIt("v1")), read);
	expect(covers[0]).toBe(0);
	expect(covers).toEqual([...covers].sort((one, other) => one - other));
	expect(versionSeen(shop, "v1")?.result).toBeGreaterThan(before ?? 0);
	expect(versionSeen(shop, "v1")?.earlierQuestions).toBeUndefined();
	expect(versionSeen(shop, "v1")?.judgedAnew).toBeUndefined();
	expect(coverOf(shop, "v1")).toEqual({ judged: 6, running: 0 });
});

test("the original during a further wave: a case of its squares is judged when its own replays all are, on every criterion", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "2" }));
	const counts = new Set<number>();
	const read = async () => {
		const stands = standsByCase(shop, "original");
		const { pairs } = (await versionReplaysResponse(
			shop.records,
			"1",
			"original",
		).json()) as ComparisonDetail;
		const judged = [...Map.groupBy(pairs, (row) => row.case)].flatMap(
			([name, its]) =>
				its.every(
					({ toReplay, readings }) =>
						!toReplay && !readings.some(({ pending }) => pending),
				)
					? [name]
					: [],
		);
		expect(
			[...stands].flatMap(([name, stand]) =>
				stand === "judged" ? [name] : [],
			),
		).toEqual(expect.arrayContaining(judged));
		expect(
			[...stands.values()].filter((stand) => stand === "judged"),
		).toHaveLength(judged.length);
		counts.add(judged.length);
	};
	const reads: Promise<void>[] = [];
	await watched(
		shop,
		() => shop.judged(shop.tryIt("v1", { cases: "6" })),
		() => reads.push(read()),
	);
	await Promise.all(reads);
	await read();
	expect([counts.has(2), counts.has(6)]).toEqual([true, true]);
});

test("while a wave is judged, a case stands as judged the moment all its own replays are, the other still in the wave (prototype 1381, moment 2)", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt("original", { cases: "2" }));
	const line = shop.tryIt(shop.worktree("a", SOONER), { cases: "2" });
	const drawn = () =>
		shop.records.comparisons.of(1).findLast(({ setup }) => setup.b === "v1");
	const files = () => {
		const its = drawn();
		return its ? Compare.judgeFilesOf(shop.records, its) : [];
	};
	for (let i = 0; i < 500 && !files().length; i++) await Bun.sleep(10);
	expect(files().length).toBeGreaterThan(0);
	expect(coverOf(shop, "v1")).toEqual({ judged: 0, running: 2 });
	const setup = drawn()?.setup;
	const one = setup?.pairs[0]?.case;
	const pairsOfOne = new Set(
		setup?.pairs.filter((pair) => pair.case === one).map(({ id }) => id),
	);
	const itemsOfOne = new Set(
		setup?.files.flatMap(({ items }) =>
			items.flatMap((item) =>
				"pair" in item && pairsOfOne.has(item.pair) ? [item.id] : [],
			),
		),
	);
	const whole = files().map(({ path }) => {
		answerAsPanel(shop.records, path);
		const answers = path.replace(/\.txt$/, ".jsonl");
		const lines = readFileSync(answers, "utf8");
		const itsOwn = lines
			.split("\n")
			.filter((each) => itemsOfOne.has(JSON.parse(each).pair));
		writeFileSync(answers, itsOwn.join("\n"));
		return { answers, lines };
	});
	Compare.readJudgesNow(shop.records);
	expect(coverOf(shop, "v1")).toEqual({ judged: 1, running: 1 });
	for (const { answers, lines } of whole) writeFileSync(answers, lines);
	await shop.judged(line);
	expect(coverOf(shop, "v1")).toEqual({ judged: 2, running: 0 });
});

test("SH-13: while a line is judged, a question answered in one order alone is counted by no reader, as its pairs say they are with the judges", async () => {
	const shop = await started();
	const line = shop.tryIt(shop.worktree("a", SOONER), { cases: "6" });
	const toJudge = () =>
		Compare.filesToJudge(
			shop.records,
			shop.records.experiments.running()?.n ?? 0,
		);
	// the original beside itself, then v1: the line asks both at once
	for (let i = 0; i < 300 && !toJudge().length; i++) await Bun.sleep(10);
	const firstOrders = toJudge().filter((path) =>
		path.endsWith("pairwise-kind-1-1.txt"),
	);
	expect(firstOrders.length).toBeGreaterThan(0);
	firstOrders.forEach((path) => {
		answerAsPanel(shop.records, path);
	});
	Compare.readJudgesNow(shop.records);
	const kindOf = <Of extends { reading: string }>(its?: readonly Of[]) =>
		its?.find(({ reading }) => reading === "kind");
	const { comparisons } = seen(shop);
	const v1 = comparisons.find(({ b }) => b === "v1");
	const { comparison, pairs } = await detailOf(shop, v1?.n ?? 0);
	expect(
		pairs.every(({ readings }) => kindOf(readings)?.pending === true),
	).toBe(true);
	expect(kindOf(comparison?.verdicts)?.answered.count).toBeGreaterThan(0);
	expect(kindOf(comparison?.verdicts)).toMatchObject({
		n: 0,
		standing: "not judged yet",
	});
	expect(kindOf(v1?.verdicts)?.standing).toBe("not judged yet");
	expect(show(shop, "v1")).not.toMatch(/kind .*(same|better|worse)/);
	expect(showComparisonAnswer(shop.context, `compare:${v1?.n}`).text).toMatch(
		/kind .*not judged yet/,
	);
	await shop.judged(line);
	const after = seen(shop).comparisons.find(({ b }) => b === "v1");
	expect(kindOf(after?.verdicts)).toMatchObject({ n: 6 });
});

test("V1-6: a version that failed 3 in a row says it stopped, with the error's name, whatever other lines do, until one of its own goes through", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "6" }));
	const second = shop.worktree("b", LATER);
	let isFailing = true;
	shop.ways.crashOn = (_, version) =>
		version === "v2" && isFailing
			? "TypeError: reply.text is not a function"
			: undefined;
	const answer = await shop.tryIt(second);
	expect(answer.exit).toBe(1);
	const words = "stopped · failed 3 in a row, TypeError";
	const stopped = {
		kind: "failed",
		words,
		at: expect.any(String),
		startedAt: expect.any(String),
	};
	expect(versionSeen(shop, "v2")?.stopped as object).toEqual(stopped);
	expect(show(shop, "v2")).toContain(`\n  ${words}`);
	// a look is none of its lines (V9-1); another version's neither
	await shop.tryIt("v2", { only: "r2" });
	await shop.judged(shop.tryIt("v1", { cases: "7" }));
	expect(versionSeen(shop, "v2")?.stopped as object).toEqual(stopped);
	expect(versionSeen(shop, "v1")?.stopped).toBeUndefined();
	expect(show(shop, "v2")).toContain(`\n  ${words}`);
	expect(show(shop, "exp:1")).toMatch(new RegExp(`^ {2}v2 .*${words}`, "m"));
	isFailing = false;
	const during = new Set<unknown>();
	await watched(
		shop,
		() => shop.judged(shop.tryIt("v2", { cases: "7" })),
		() => {
			const version = versionSeen(shop, "v2");
			if (version?.progress) during.add(version.stopped);
		},
	);
	expect([...during]).toEqual([undefined]);
	expect(versionSeen(shop, "v2")?.stopped).toBeUndefined();
	expect(show(shop, "v2")).not.toContain("stopped");
});

test("V1-6: replays that never came back say so on the version whose line it was, never on the one before it", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "6" }));
	shop.ways.onReplay = (id) => {
		if (id.includes("/v2/"))
			throw new ReplayEnded({ kind: "lost" }, `${id} never came back`);
	};
	await shop.tryIt(shop.worktree("b", LATER));
	expect(versionSeen(shop, "v2")?.stopped).toMatchObject({
		kind: "gone",
		words: "stopped · 3 replays in a row never came back",
	});
	expect(versionSeen(shop, "v1")?.stopped).toBeUndefined();
	expect(versionSeen(shop, "v1")?.stage?.halt).toBeUndefined();
});

test("V1-7: a confirmed version names the comparison that confirmed it, against the original", async () => {
	const shop = await started({ conversations: 24 });
	const made = shop.worktree("a", SOONER);
	await shop.judged(shop.tryIt(made));
	expect(versionSeen(shop, "v1")?.confirmation).toBeUndefined();
	await shop.judged(shop.confirm(made, "8"));
	const { confirmation, result } = versionSeen(shop, "v1") ?? {};
	const confirming = seen(shop).comparisons.find(({ n }) => n === confirmation);
	expect(confirming).toMatchObject({ a: "original", isConfirming: true });
	expect(confirming?.judgedAt).toBeDefined();
	expect(result).not.toBe(confirmation);
});

test("V1-12: outputs that are the original's are said once, whatever the questions", async () => {
	const shop = await started();
	const answer = await shop.judged(
		shop.tryIt(
			shop.worktree("a", "thank you, it comes Monday by claude-haiku-5-5"),
		),
	);
	for (const text of [answer.text, show(shop, "v1")])
		expect(text.match(/identical to the original's on/g)).toHaveLength(1);
});

test("SH-7: outputs that are those of another version it is judged against name that version", async () => {
	const shop = shopWith();
	await shop.start();
	const first = shop.worktree("a", "it comes, thanks");
	await shop.judged(shop.tryIt(first));
	const same = shop.worktree("b", "it comes, thanks", "main");
	writeFileSync(join(same, "notes.txt"), "the same reply, by other code");
	git(same, "add", ".");
	git(same, "commit", "-qm", "the same words");
	const { text } = await shop.judged(shop.tryIt(same, { against: "v1" }));
	const said =
		"the version's outputs are identical to v1's on 6 of 6 cases: the change did not reach the output";
	expect(text).toContain(said);
	expect(text).not.toContain("the original's on");
	const show = (flags = {}) =>
		showExperiment(shop.context, {
			verb: "show",
			args: ["v2"],
			flags,
			folder: shop.folder,
		}).text;
	expect(show()).toContain(said);
	expect(show({ against: "v1" })).toContain(said);
});

test("the original's own work beside a version: 7 of 18 on its row until its replays are in; then reused by the next version, since when", async () => {
	const shop = await started();
	const told: string[] = [];
	await watched(
		shop,
		() => shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "6" })),
		() => {
			const { progress, stage } = versionSeen(shop, "original") ?? {};
			if (progress) told.push(stage?.words ?? "");
			if (progress) expect(progress.startedAt).toBeDefined();
		},
	);
	expect(
		told.some((each) =>
			/^replaying the original · \d+ of 18 replays/.test(each),
		),
	).toBe(true);
	expect(told.some((each) => each.endsWith("stopped"))).toBe(false);
	expect(versionSeen(shop, "original")?.progress).toBeUndefined();
	const boxOf = (version: string) =>
		versionSeen(shop, version)?.stage?.times?.find(({ at }) => at === 1);
	expect(boxOf("v1")?.reusedFrom).toBeUndefined();
	await shop.judged(shop.tryIt(shop.worktree("b", LATER)));
	expect(boxOf("v2")?.reusedFrom).toBe(boxOf("v1")?.startedAt as string);
	// its work: its first replay sent, its last judgment in
	const result = seen(shop).comparisons.find(({ b }) => b === "v2");
	const times = versionSeen(shop, "v2")?.stage?.times ?? [];
	expect(result?.startedAt).toBe(
		times.find(({ at }) => at === 2)?.startedAt as string,
	);
	expect(result?.judgedAt).toBe(
		times.find(({ at }) => at === 3)?.endedAt as string,
	);
});

test("on three cases `show compare:<n>` gives the word, the score and the interval, as on any number", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "3" }));
	// the first is the original against itself
	const itself = showComparisonAnswer(shop.context, "compare:1").text;
	expect(itself).toContain(
		"says when (judge, write): score 0, interval −100 to +100 · 6/6 answered",
	);
	const { text } = showComparisonAnswer(shop.context, "compare:2");
	expect(text).toContain(
		"says when (judge, write): v1 can't tell: −43 to +100 would look the same · worse 0 · same 0 · better 9 · 9 replays · score +100, interval −43 to +100",
	);
});

test("D38, D39: at every moment of the judging a row adds up to the replays it says, of how many until it is through, and none goes down; the step's bar moves before its count does; a second wave over the first too", async () => {
	const shop = await started();
	/** Of each question, its counts one after the other, in the comparison shown. */
	const counts = new Map<string, number[]>();
	const bars: { judgments: number; replays: number }[] = [];
	const shownOf = () => {
		const version = versionSeen(shop, "v1");
		const { judgments, done = 0 } = version?.stage ?? {};
		if (judgments) bars.push({ judgments: judgments.done, replays: done });
		const result =
			version?.result && Compare.stateOf(shop.records, version.result);
		if (!result) return;
		for (const { reading, went, replaysAsked } of result.verdicts) {
			const { better = 0, same = 0, worse = 0 } = went ?? {};
			const count = better + same + worse;
			if (replaysAsked === undefined) expect(count).toBe(result.pairs);
			else {
				expect(replaysAsked).toBe(result.pairs);
				expect(count).toBeLessThan(replaysAsked);
			}
			counts.set(reading, [...(counts.get(reading) ?? []), count]);
			if (count && replaysAsked)
				expect(show(shop, "v1")).toContain(
					` · ${count} of ${replaysAsked} replays`,
				);
		}
	};
	const isRising = (numbers: number[]) =>
		numbers.every((each, at) => at === 0 || each >= (numbers[at - 1] ?? 0));
	/** The line's judge files answered one after another, the page and the terminal read after each. */
	const judgedOneByOne = async (line: Promise<unknown>) => {
		let isOver = false;
		const ended = line.finally(() => {
			isOver = true;
		});
		while (!isOver) {
			const { n = 0 } = shop.records.experiments.running() ?? {};
			for (const path of Compare.filesToJudge(shop.records, n)) {
				shownOf();
				answerAsPanel(shop.records, path);
				Compare.readJudgesNow(shop.records);
				shownOf();
			}
			await Bun.sleep(5);
		}
		await ended;
		shownOf();
	};
	await judgedOneByOne(shop.tryIt(shop.worktree("a", SOONER), { cases: "2" }));
	// one question was answered before another
	expect([...counts.values()].some((its) => its.includes(0))).toBe(true);
	expect(bars.some((each) => each.judgments > 0 && each.replays === 0)).toBe(
		true,
	);
	expect(isRising(bars.map(({ judgments }) => judgments))).toBe(true);
	await judgedOneByOne(shop.tryIt("v1", { cases: "6" }));
	for (const its of counts.values()) expect(isRising(its)).toBe(true);
	const last = Compare.stateOf(
		shop.records,
		versionSeen(shop, "v1")?.result as number,
	);
	expect(last?.pairs).toBe(18);
	expect(last?.verdicts.map(({ replaysAsked }) => replaysAsked)).toEqual([
		undefined,
		undefined,
		undefined,
	]);
});

test("the step back on the rubric at v2: the deciding question reworded, a guard taken out, one added; the original and both versions are judged on it, and nothing is replayed again", async () => {
	const shop = shopWith();
	open.push(shop);
	await shop.start();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you"), {
			cases: "6",
		}),
	);
	await shop.judged(shop.tryIt(shop.worktree("b", "it comes Monday")));
	const sent = shop.sent.length;
	shop.write(
		FILE.replace("customer sooner", "customer first")
			.replace("    length: { check: words 2-12 }\n", "")
			.replace("    kind:", "    facts: Which reply is surer?\n    kind:"),
	);
	for (const version of ["original", "v1", "v2"])
		expect((await shop.judged(shop.tryIt(version))).exit).toBe(0);
	expect(shop.sent).toHaveLength(sent);
	const [each] = Overview.of(shop.records).experiments;
	expect(
		each?.versions.map(({ earlierQuestions }) => earlierQuestions),
	).toEqual([undefined, undefined, undefined]);
	const result = each?.versions.at(-1)?.result;
	expect(
		each?.comparisons
			.find(({ n }) => n === result)
			?.verdicts.map(({ reading }) => reading),
	).toEqual(["says when", "facts", "kind"]);
});
