// The experiments as the page and the index list them: a version's result, what became of it, how far the one under way is,
// and the best so far.
import { expect, setSystemTime, test } from "bun:test";
import { EXIT, type OverviewExperiment } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { budgetBriefLine } from "../cost";
import { experimentBriefLines } from "./brief-lines";
import { Halts } from "./halts";
import { Overview } from "./overview";
import { type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

const SOONER = "Monday it comes, thank you";
const COLDER = "Monday it comes";

const seen = (shop: Shop) =>
	Overview.of(shop.records).experiments[0] as OverviewExperiment;
const versionIn = (shop: Shop, name: string) =>
	seen(shop).versions.find((each) => each.name === name);

async function shopStarted() {
	const shop = shopWith();
	await shop.judged(shop.start());
	return shop;
}

test("what an experiment is, each version's result against the original, and its best: better on most, less what it is worse on", async () => {
	const shop = await shopStarted();
	expect(seen(shop)).toMatchObject({
		n: 1,
		question: "Customers learn when their order arrives",
		phase: "running",
		step: "shop/write",
		final: "shop/send",
		cases: 12,
		comparisons: [],
	});
	expect(seen(shop).best).toBeUndefined();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	await shop.judged(shop.tryIt(shop.worktree("b", COLDER, "a")));
	const { versions, comparisons, best, questions } = seen(shop);
	expect(questions.map(({ name }) => name)).toEqual([
		"says when",
		"kind",
		"length",
	]);
	expect(versions.map(({ name, why }) => [name, why])).toEqual([
		["original", undefined],
		["v1", `it says: ${SOONER}`],
		["v2", `it says: ${COLDER}`],
	]);
	// v2 was read against v1 too: its result is the one against the original
	const result = comparisons.find(({ n }) => n === versions[2]?.result);
	expect([result?.a, result?.b]).toEqual(["original", "v2"]);
	expect(comparisons.some(({ a, b }) => a === "v1" && b === "v2")).toBe(true);
	expect(best).toEqual({
		version: "v1",
		results: [
			{
				criterion: "says when",
				standing: "better",
				// what its name stands for, for a list that has the experiment's line alone
				asked: {
					asks: "Which reply tells the customer sooner when the order arrives?",
					grader: "pairwise",
				},
			},
		],
	});
	expect(Overview.lineOf(seen(shop))).toEqual({
		n: 1,
		question: "Customers learn when their order arrives",
		phase: "running",
		at: comparisons[0]?.at as string,
		best,
		// SQ6: the list's chart reads the best version's main question
		main: {
			version: "v1",
			question: "says when",
			grader: "pairwise",
			winRate: expect.any(Object),
			spread: expect.any(Object),
			n: 6,
			needed: 6,
			word: "better",
		},
		// SQ6: 6 conversations held back allow one confirmation, none taken yet
		confirmationsLeft: 1,
		stage: {
			kind: "judging",
			at: 3,
			replays: { done: 18, of: 18 },
			judgments: { done: 144, of: 144 },
			done: 144,
			of: 144,
			unit: "judgments",
			words: "v2 judged",
			// T149: its stages timed by its records
			times: expect.any(Array),
		},
	});
});

test("T50: what stopped its line stands, with its cause and next line, on the experiment and its version, and in show's answer alike, until a line goes on", async () => {
	const shop = await shopStarted();
	const stopped = {
		exit: EXIT.failed,
		text: "v2's server stopped after 7 of 18 replays: exit 1, Cannot find module 'zod'\nits log: …",
		next: ["gbench try v2"],
	};
	Halts.note(shop.records, "try", "gbench try v2", stopped);
	const halt = {
		cause:
			"v2's server stopped after 7 of 18 replays: exit 1, Cannot find module 'zod'",
		next: "gbench try v2",
		who: "agent" as const,
		// D2-6: when it stopped, for the stopped box's tip
		at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
	};
	expect(seen(shop).stage?.halt).toEqual(halt);
	expect(versionIn(shop, "original")?.stage?.halt).toEqual(halt);
	expect(
		showExperiment(shop.context, {
			verb: "show",
			args: [],
			flags: {},
			folder: shop.folder,
		}).text,
	).toContain(`  stopped: ${halt.cause}`);
	// a show is no line of the experiment's; a try that goes on clears it
	Halts.note(shop.records, "show", "gbench show", stopped);
	expect(seen(shop).stage?.halt).toEqual(halt);
	Halts.note(shop.records, "try", "gbench try v2", {
		...stopped,
		exit: EXIT.done,
	});
	expect(seen(shop).stage?.halt).toBeUndefined();
	// a stop that waits on the person's yes says so: they act, not their agent
	Halts.note(shop.records, "finish", "gbench finish v2", {
		exit: EXIT.refused,
		text: "finish stopped before the held-back check: claude-haiku-5-5 has no price",
		next: ["gbench finish v2 --ok '<their words>'"],
	});
	expect(seen(shop).stage?.halt).toEqual({
		cause:
			"finish stopped before the held-back check: claude-haiku-5-5 has no price",
		next: "gbench finish v2 --ok '<their words>'",
		who: "person",
		at: expect.any(String),
	});
});

test("D2-2: a line stopped with its judge files waiting: the halted version's stage says them, as the experiment's does, its next `gbench judge`", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	// no judging agent beside it: the line stops, its files left waiting
	const stopped = await shop.tryIt(shop.worktree("a", SOONER));
	expect(stopped.exit).toBe(4);
	Halts.note(shop.records, "try", "gbench try v1", stopped);
	const experiment = seen(shop);
	expect(experiment.stage?.waiting).toMatch(
		/^\d+ judge files? waiting: gbench judge$/,
	);
	const halted = versionIn(shop, "v1")?.stage;
	expect(halted?.halt?.cause).toContain("no judging agent asked");
	expect(halted?.waiting).toBe(experiment.stage?.waiting);
}, 60_000);

test("D3-4: a version replayed, its judge files waiting and no line under way nor stopped, still shows its stage: judging, the files waiting", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	// its line ended with its files left, no halt noted (an instance gone mid-line, a halt cleared since)
	await shop.tryIt(shop.worktree("a", SOONER));
	const experiment = seen(shop);
	expect(experiment.stage?.halt).toBeUndefined();
	const judging = versionIn(shop, "v1")?.stage;
	expect(judging).toMatchObject({ at: 3, done: 0, unit: "judgments" });
	expect(judging?.waiting).toBe(experiment.stage?.waiting);
	expect(judging?.waiting).toMatch(/^\d+ judge files? waiting: gbench judge$/);
}, 60_000);

test("the version under way says how far its replays are, then its judges; nothing once the line has ended", async () => {
	const shop = await shopStarted();
	const told: string[] = [];
	let isSilent = false;
	// what it says, each change once: read at each replay and as each wave's judge files are handed out, before any is
	// answered, so every wave's "judging 0/…" is seen whatever the machine's speed; the interval only looks for silence
	const tell = () => {
		const { progress } = versionIn(shop, "v1") ?? {};
		const { result } = versionIn(shop, "v1") ?? {};
		if (told.length && !progress && !result) isSilent = true;
		const words =
			progress && `${progress.doing} ${progress.done}/${progress.of}`;
		if (words && words !== told.at(-1)) told.push(words);
	};
	shop.ways.onReplay = tell;
	shop.ways.onJudgeFiles = tell;
	const line = shop.tryIt(shop.worktree("a", SOONER));
	const mark = Overview.markOf(shop.records);
	const watching = setInterval(tell, 1);
	await shop.judged(line);
	clearInterval(watching);
	// each wave its own count: the quick look's 6 cases once, then each wave's 3 cases filled to 3
	expect(told[0]).toBe("replaying 0/6");
	expect(told).toContain("replaying 2/6");
	// each of the 3 waves judged in its turn: the quick look, waves 1 and 2
	expect(told.filter((each) => each === "judging 0/24")).toHaveLength(3);
	// from the first replay to the last answer it says something
	expect(isSilent).toBe(false);
	expect(told.some((each) => each.startsWith("judging 0/"))).toBe(true);
	expect(versionIn(shop, "v1")?.progress).toBeUndefined();
	expect(Overview.markOf(shop.records)).not.toBe(mark);
});

test("W-16: while a line runs on another version, a judged one keeps where its records stand, as when none runs", async () => {
	const shop = await shopStarted();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	const idle = versionIn(shop, "v1")?.stage;
	expect(idle).toMatchObject({ at: 3, words: "v1 judged" });
	const kept: unknown[] = [];
	shop.ways.onReplay = () => {
		if (versionIn(shop, "v2")?.progress)
			kept.push(versionIn(shop, "v1")?.stage);
	};
	await shop.judged(shop.tryIt(shop.worktree("b", COLDER, "a")));
	expect(kept.length).toBeGreaterThan(0);
	for (const each of kept) expect(each).toEqual(idle);
});

test("T51: a stage of replays under way says the time left, as those in so far took (T47's words)", async () => {
	const shop = await shopStarted();
	const said = new Set<string>();
	shop.ways.onReplay = () => {
		const words = seen(shop).stage?.words;
		if (words) said.add(words);
	};
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	expect(
		[...said].some((words) =>
			// the wave under way named, its own count (SQ6)
			/^replaying v1 · (quick look|wave \d of \d) · \d+ of \d+ replays, (about \d+ min|under a minute) left$/.test(
				words,
			),
		),
	).toBe(true);
});

test("half a question's answers are no result: no mark, no best, until they are all in", async () => {
	const shop = await shopStarted();
	const halves = new Set<string>();
	const watching = setInterval(() => {
		const { comparisons, best, versions } = seen(shop);
		const [first] = comparisons;
		const isPart = versions.some(
			({ progress }) => progress?.doing === "judging",
		);
		const state = Compare.stateOf(shop.records, first?.n ?? 0);
		for (const { reading, answered } of state?.verdicts ?? [])
			if (isPart && answered.count < answered.of) {
				const shown = first?.verdicts.find((each) => each.reading === reading);
				halves.add(
					`${shown?.standing} ${shown?.winRate ?? ""}${best ? "best" : ""}`,
				);
			}
	}, 1);
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	clearInterval(watching);
	expect([...halves]).toEqual(["not judged yet "]);
	expect(seen(shop).best?.version).toBe("v1");
});

test("judged against the original wave by wave, then the version it was made from: each count only rises; the best changes with that end alone", async () => {
	const shop = await shopStarted();
	await shop.judged(shop.tryIt(shop.worktree("a", COLDER)));
	const before = seen(shop).best?.version;
	const told = new Set<string>();
	const counts: [number, number][] = [];
	const watching = setInterval(() => {
		const { progress } = versionIn(shop, "v2") ?? {};
		if (!progress) return;
		told.add(`${seen(shop).best?.version}`);
		if (progress.doing === "judging") {
			told.add(`of ${progress.of}`);
			counts.push([progress.of, progress.done]);
		}
	}, 1);
	await shop.judged(shop.tryIt(shop.worktree("b", SOONER, "a")));
	clearInterval(watching);
	const drawn = seen(shop).comparisons.filter(({ b }) => b === "v2");
	// one comparison with the original after each of the 3 waves, then one with v1 once the round is complete
	expect(drawn).toHaveLength(4);
	expect(drawn.filter(({ a }) => a === "v1")).toHaveLength(1);
	expect([...told]).toContain(`${before}`);
	expect([...told].filter((each) => !each.startsWith("of "))).toHaveLength(1);
	// each count, a wave's or the round's end, only rises: a new one starts once the last is all in
	const runs: number[][] = [];
	counts.forEach(([of, done], at) => {
		const [lastOf, lastDone] = counts[at - 1] ?? [];
		const isNext = lastOf !== of || (lastDone === lastOf && done < lastDone);
		if (isNext || !runs.length) runs.push([]);
		runs.at(-1)?.push(done);
	});
	for (const dones of runs)
		expect(dones).toEqual(dones.toSorted((one, other) => one - other));
	expect(seen(shop).ended).toBeUndefined();
	await shop.finish();
	expect(seen(shop)).toMatchObject({ phase: "ended", ended: "finished" });
	// as its lines are kept: what ended it is the first of the two that answered since
	const { ended = "" } = shop.records.experiments.get(1) ?? {};
	expect(
		shop.records.activity.firstVerbSince(ended, ["start", "finish"]),
	).toBeUndefined();
	for (const command of ["gbench show", "gbench start a.yaml", "gbench finish"])
		shop.records.activity.add({ kind: "verb", act: true, command, text: "" });
	expect(seen(shop).ended).toBe("stopped");
});

test("a version can be read from before its first replay is in, as replays until a judge has answered", async () => {
	const shop = await shopStarted();
	const told = new Set<string>();
	const readable = () => versionIn(shop, "v1")?.unjudged ?? false;
	shop.ways.onReplay = (id) =>
		told.add(`${id.split("/")[2]} ${readable() ? "some in" : "none in"}`);
	const made = shop.worktree("a", SOONER);
	await shop.tryIt(made, { until: "replays" });
	expect([...told]).toContain("v1 some in");
	expect([...told]).not.toContain("v1 none in");
	expect(versionIn(shop, "v1")).toMatchObject({ unjudged: true });
	expect(versionIn(shop, "v1")?.result).toBeUndefined();
	expect(versionIn(shop, "original")?.unjudged).toBeUndefined();
	await shop.judged(shop.tryIt(made));
	expect(versionIn(shop, "v1")?.unjudged).toBeUndefined();
	expect(versionIn(shop, "v1")?.result).toBeDefined();
});

test("a version being finished: how far its replays held back are, then their judges; then confirmed, by both its comparisons", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const made = shop.worktree("a", SOONER);
	await shop.judged(shop.tryIt(made));
	const told = new Set<string>();
	const tell = () => {
		const { progress } = versionIn(shop, "v1") ?? {};
		if (progress) told.add(`${progress.doing} ${progress.done}/${progress.of}`);
	};
	shop.ways.onReplay = tell;
	const line = shop.finish(made);
	const watching = setInterval(tell, 1);
	await shop.judged(line);
	clearInterval(watching);
	// 8 conversations held back, 3 replays each
	expect([...told].some((each) => /^replaying \d+\/24$/.test(each))).toBe(true);
	expect([...told].some((each) => each.startsWith("judging "))).toBe(true);
	expect(versionIn(shop, "v1")).toMatchObject({
		decided: {
			kind: "confirmed",
			reason: "better again: says when · held: kind, length",
		},
	});
	expect(versionIn(shop, "v1")?.progress).toBeUndefined();
	const { comparisons, best, phase } = seen(shop);
	// one comparison a wave on the cases worked on: confirmed by both sets
	expect([
		...new Map(
			comparisons
				.filter(({ b }) => b === "v1")
				.map(({ a, set }) => [`${a} ${set}`, [a, set ?? "worked on"]]),
		).values(),
	]).toEqual([
		["original", "test"],
		["original", "worked on"],
	]);
	expect([best?.version, phase]).toEqual(["v1", "ended"]);
	// SQ6: finish took one of the 3 looks the 8 held back allow
	expect(seen(shop)).toMatchObject({
		ended: "finished",
		heldBack: 8,
		confirmationsLeft: 2,
	});
	expect(Overview.lineOf(seen(shop)).confirmationsLeft).toBe(2);
}, 20_000);

test("a version confirmed is the best whatever else reads better; what was found of it last is said", async () => {
	const shop = await shopStarted();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	await shop.judged(shop.tryIt(shop.worktree("b", COLDER)));
	const found = (version: string, kind: "confirmed" | "not confirmed") =>
		shop.records.decisions.add(1, { version, kind, reason: "read it" });
	expect(versionIn(shop, "v2")?.decided).toBeUndefined();
	expect(seen(shop).best?.version).toBe("v1");
	found("v2", "confirmed");
	expect(versionIn(shop, "v2")?.decided).toEqual({
		kind: "confirmed",
		reason: "read it",
	});
	expect(seen(shop).best?.version).toBe("v2");
	found("v2", "not confirmed");
	expect(seen(shop).best?.version).toBe("v1");
});

test("T51: a version better only on a question that must not get worse is never the best", async () => {
	const shop = await shopStarted();
	// says when as the original's (Monday as far in), kinder: better on kind alone
	// --full: read whole, not stopped once better is out of reach on says when
	await shop.judged(
		shop.tryIt(shop.worktree("a", "thank, sorry, comes Monday"), {
			full: true,
		}),
	);
	// newest first: the round's whole read
	const kind = seen(shop)
		.comparisons.find(({ b }) => b === "v1")
		?.verdicts.find(({ reading }) => reading === "kind");
	expect(kind?.standing).toBe("better");
	expect(seen(shop).best).toBeUndefined();
});

test("T116d: the brief's status lines: the instance idle, the running experiment's stage and judge files waiting, the budget left", async () => {
	const shop = await shopStarted();
	expect(experimentBriefLines(shop.records)).toEqual([
		"instance: idle",
		"experiment exp:1 running: original replayed",
	]);
	expect(budgetBriefLine(shop.records)).toBe(
		"budget: $49.82 left of $50.00 · kept after purges",
	);
	// a version tried, its judges not back yet: the instance busy, the files waiting said
	const trying = shop.tryIt(shop.worktree("a", SOONER));
	let waiting: string[] = [];
	for (
		let tries = 0;
		tries < 200 && !waiting.some((each) => each.includes("judge file"));
		tries++
	) {
		await Bun.sleep(10);
		waiting = experimentBriefLines(shop.records);
	}
	// read as the judge files are drawn: the fixture's records keep their own clock
	const drawnAt = seen(shop).stage?.times?.at(-1)?.startedAt as string;
	setSystemTime(new Date(Date.parse(drawnAt) + 1_000));
	waiting = experimentBriefLines(shop.records);
	setSystemTime();
	expect(waiting[0]).toBe("instance: busy · exp:1, below");
	// T150: no estimate before 2 are in; T149: the time so far since its judge files were drawn
	expect(waiting[1]).toMatch(
		/^experiment exp:1 running: judging v1 · quick look · 0 of 24 judgments, estimating… · (under a minute|\d+ min|\d+ h( \d+ min)?) so far · 4 judge files waiting: gbench judge$/,
	);
	expect(waiting).toHaveLength(2);
	await shop.judged(trying);
}, 20_000);

test("judging's stall is told from its records alone: a process reading them 30 min after the judge files were drawn says it at once", async () => {
	const shop = await shopStarted();
	const trying = shop.tryIt(shop.worktree("a", SOONER));
	let drawnAt: string | undefined;
	for (let tries = 0; tries < 200 && !drawnAt; tries++) {
		await Bun.sleep(10);
		drawnAt = seen(shop).stage?.times?.find((each) => each.at === 3)?.startedAt;
	}
	try {
		// the first read of this count in this process, 30 min on: no move remembered, the records' time alone
		setSystemTime(
			new Date(Date.parse(drawnAt as string) + 30 * 60_000 + 1_000),
		);
		expect(experimentBriefLines(shop.records)[1]).toContain(
			"judging v1 · quick look · 0 of 24 judgments · stalled 30 min on the judging agent: gbench judge",
		);
		expect(seen(shop).stage?.since).toBe(drawnAt);
	} finally {
		setSystemTime();
	}
	await shop.judged(trying);
}, 20_000);

test("V5-m12: bare gbench's experiment line says stopped once: in its state word, the cause after it", async () => {
	const shop = await shopStarted();
	Halts.note(shop.records, "try", "gbench try v1", {
		exit: EXIT.failed,
		text: "2 judge files and no judging agent asked",
		next: ["gbench judge"],
	});
	const [, line = ""] = experimentBriefLines(shop.records);
	expect(line).toBe(
		"experiment exp:1 stopped: original replayed · 2 judge files and no judging agent asked",
	);
	expect(line.match(/stopped/g)).toHaveLength(1);
});

test("SQ6: none held back, no confirmations left counted: show says new replays stand in (sequential-testing §3.6)", async () => {
	const shop = shopWith({ conversations: 8 });
	await shop.judged(shop.start());
	expect(Overview.lineOf(seen(shop))).not.toHaveProperty("confirmationsLeft");
	const head = showExperiment(shop.context, {
		verb: "show",
		args: ["exp:1"],
		flags: {},
		folder: shop.folder,
	}).text.split("\n")[0];
	expect(head).toEndWith(" · none held back: new replays stand in");
});
