// The experiments as the page and the index list them: a version's result, what became of it, how far the one under way is,
// and the best so far.
import { expect, setSystemTime, test } from "bun:test";
import { EXIT, type OverviewExperiment } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { budgetBriefLine } from "../cost";
import { Halts } from "./halts";
import { Overview } from "./reading/overview";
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
	await shop.start();
	return shop;
}

test("the best of two better on the goal: one that also gained on what must not get worse is never the lesser for it", async () => {
	const shop = await shopStarted();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	await shop.judged(shop.tryIt(shop.worktree("b", `${SOONER}, sorry`, "a")));
	const { best } = seen(shop);
	expect(best?.version).toBe("v2");
	expect(best?.results.map(({ standing }) => standing)).toEqual([
		"better",
		"better",
	]);
});

test("what an experiment is, each version's result against the original, and its best: better on most, less what it is worse on", async () => {
	const shop = await shopStarted();
	expect(seen(shop)).toMatchObject({
		n: 1,
		question: "Customers learn when their order arrives",
		phase: "running",
		step: "shop/write",
		final: "shop/send",
		cases: 0,
		stage: { words: "no version tried yet" },
		comparisons: [],
	});
	expect(seen(shop).best).toBeUndefined();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	await shop.judged(shop.tryIt(shop.worktree("b", COLDER, "a")));
	await shop.judged(shop.tryIt("v2", { against: "v1" }));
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
	// v2 was last asked against v1: its result is that one
	const result = comparisons.find(({ n }) => n === versions[2]?.result);
	expect([result?.a, result?.b]).toEqual(["v1", "v2"]);
	expect(comparisons.some(({ a, b }) => a === "original" && b === "v2")).toBe(
		true,
	);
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
		stage: {
			at: 3,
			// v2 against v1, its result: what it was judged on before is another's
			done: 18,
			of: 18,
			unit: "replays judged",
			words: "v2 judged",
			// T149: its stages timed by its records
			start: { startedAt: expect.any(String), endedAt: expect.any(String) },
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
	Halts.note(shop.records, "try", stopped);
	const halt = {
		cause:
			"v2's server stopped after 7 of 18 replays: exit 1, Cannot find module 'zod'",
		next: "gbench try v2",
		who: "agent" as const,
		// D2-6: when it stopped, for the stopped box's tip
		at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
	};
	expect(seen(shop).stage?.halt).toEqual(halt);
	expect(
		showExperiment(shop.context, {
			verb: "show",
			args: [],
			flags: {},
			folder: shop.folder,
		}).text,
	).toContain(`  stopped: ${halt.cause}`);
	// a show is no line of the experiment's; a try that goes on clears it
	Halts.note(shop.records, "show", stopped);
	expect(seen(shop).stage?.halt).toEqual(halt);
	Halts.note(shop.records, "try", {
		...stopped,
		exit: EXIT.done,
	});
	expect(seen(shop).stage?.halt).toBeUndefined();
	// a stop that waits on the person's yes says so: they act, not their agent
	Halts.note(shop.records, "finish", {
		exit: EXIT.refused,
		text: "finish stopped before the confirmation: claude-haiku-5-5 has no price",
		next: ["gbench finish v2 --ok '<their words>'"],
	});
	expect(seen(shop).stage?.halt).toEqual({
		cause:
			"finish stopped before the confirmation: claude-haiku-5-5 has no price",
		next: "gbench finish v2 --ok '<their words>'",
		who: "person",
		at: expect.any(String),
	});
});

test("V9-1: an --only look that fails keeps its failure to the look: the experiment's state and halt stay its own, a look gone well clears none", async () => {
	const shop = await shopStarted();
	const before = seen(shop).stage;
	const look = { only: "r2" };
	Halts.note(
		shop.records,
		"try",
		{
			exit: EXIT.failed,
			text: "f045446 not ready: its server ended before it answered",
			next: ["gbench try ../v9-scratch --only r2"],
		},
		look,
	);
	expect(seen(shop).stage).toEqual(before);
	const stopped = {
		exit: EXIT.failed,
		text: "v2's server stopped after 7 of 18 replays",
		next: ["gbench try v2"],
	};
	Halts.note(shop.records, "try", stopped);
	const halt = seen(shop).stage?.halt;
	expect(halt?.cause).toBe("v2's server stopped after 7 of 18 replays");
	Halts.note(
		shop.records,
		"try",
		{ exit: EXIT.done, text: "a · it says: Monday", next: [] },
		look,
	);
	expect(seen(shop).stage?.halt).toEqual(halt);
});

test("D2-2: a line stopped with its judge files waiting: the halted version's stage says them, as the experiment's does, its next `gbench judge`", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	// no judging panel beside it: the line stops, its files left waiting
	const stopped = await shop.tryIt(shop.worktree("a", SOONER));
	expect(stopped.exit).toBe(4);
	Halts.note(shop.records, "try", stopped);
	const experiment = seen(shop);
	expect(experiment.stage?.waiting).toMatch(
		/^\d+ judge files? waiting(?: \(.*\))?: gbench judge --panel$/,
	);
	const halted = versionIn(shop, "v1")?.stage;
	expect(halted?.halt?.cause).toContain("no judging panel asked");
	expect(halted?.waiting).toBe(experiment.stage?.waiting);
}, 60_000);

test("D3-4: a version replayed, its judge files waiting and no line under way nor stopped, still shows its stage: judging, the files waiting", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	// its line ended with its files left, no halt noted (an instance gone mid-line, a halt cleared since)
	await shop.tryIt(shop.worktree("a", SOONER));
	const experiment = seen(shop);
	expect(experiment.stage?.halt).toBeUndefined();
	const judging = versionIn(shop, "v1")?.stage;
	expect(judging).toMatchObject({ at: 3, done: 0, unit: "replays judged" });
	expect(judging?.waiting).toBe(experiment.stage?.waiting);
	expect(judging?.waiting).toMatch(
		/^\d+ judge files? waiting(?: \(.*\))?: gbench judge --panel$/,
	);
}, 60_000);

test("the version under way says how far its replays are, then its judges; nothing once the line has ended", async () => {
	const shop = await shopStarted();
	const told: string[] = [];
	let isSilent = false;
	const tell = () => {
		const { progress } = versionIn(shop, "v1") ?? {};
		const { result } = versionIn(shop, "v1") ?? {};
		if (told.length && !progress && !result) isSilent = true;
		if (progress)
			told.push(`${progress.doing} ${progress.done}/${progress.of}`);
	};
	shop.ways.onReplay = tell;
	const line = shop.tryIt(shop.worktree("a", SOONER));
	const mark = Overview.markOf(shop.records);
	const watching = setInterval(tell, 1);
	await shop.judged(line);
	clearInterval(watching);
	expect(told[0]).toBe("replaying 0/18");
	expect(told).toContain("replaying 12/18");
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
			/^replaying v1 · \d+ of 18 replays, (about \d+ min|under a minute) left$/.test(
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

test("judged against the original then against another version, each count whole from its start to its end; the best changes with that end alone", async () => {
	const shop = await shopStarted();
	await shop.judged(shop.tryIt(shop.worktree("a", COLDER)));
	const before = seen(shop).best?.version;
	const told = new Set<string>();
	const counts: number[] = [];
	const watching = setInterval(() => {
		const { progress } = versionIn(shop, "v2") ?? {};
		if (!progress) return;
		told.add(`${seen(shop).best?.version}`);
		if (progress.doing === "judging") {
			told.add(`of ${progress.of}`);
			counts.push(progress.done);
		}
	}, 1);
	await shop.judged(shop.tryIt(shop.worktree("b", SOONER, "a")));
	clearInterval(watching);
	await shop.judged(shop.tryIt("v2", { against: "v1" }));
	const drawn = seen(shop).comparisons.filter(({ b }) => b === "v2");
	expect(drawn).toHaveLength(2);
	// one count, whole from the start to the end
	expect([...told].filter((each) => each.startsWith("of "))).toHaveLength(1);
	expect([...told]).toContain(`${before}`);
	expect([...told].filter((each) => !each.startsWith("of "))).toHaveLength(1);
	expect(counts).toEqual(counts.toSorted((one, other) => one - other));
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

test("a version can be read from before its first replay is in, as replays until its comparison is drawn", async () => {
	const shop = await shopStarted();
	const told = new Set<string>();
	const readable = () => versionIn(shop, "v1")?.unjudged ?? false;
	shop.ways.onReplay = (id) =>
		told.add(`${id.split("/")[2]} ${readable() ? "some in" : "none in"}`);
	const made = shop.worktree("a", SOONER);
	await shop.judged(shop.tryIt(made));
	expect([...told]).toContain("v1 some in");
	expect([...told]).not.toContain("v1 none in");
	expect(versionIn(shop, "original")?.unjudged).toBeUndefined();
	expect(versionIn(shop, "v1")?.unjudged).toBeUndefined();
	expect(versionIn(shop, "v1")?.result).toBeDefined();
});

test("a version being finished: how far the replays that confirm it are, then their judges; then confirmed, by both its comparisons", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const made = shop.worktree("a", SOONER);
	await shop.judged(shop.tryIt(made));
	const told = new Set<string>();
	const tell = () => {
		const { progress } = versionIn(shop, "v1") ?? {};
		if (progress) told.add(`${progress.doing} ${progress.done}/${progress.of}`);
	};
	shop.ways.onReplay = tell;
	const line = shop.confirm(made, "8");
	const watching = setInterval(tell, 1);
	await shop.judged(line);
	clearInterval(watching);
	// 8 conversations no version ran on, 3 replays each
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
	expect(
		comparisons
			.filter(({ b }) => b === "v1")
			.map(({ a, isConfirming }) => [
				a,
				isConfirming ? "confirms" : "worked on",
			]),
	).toEqual([
		["original", "confirms"],
		["original", "worked on"],
	]);
	expect([best?.version, phase]).toEqual(["v1", "running"]);
}, 20_000);

test("one replay a case, the original has none to be judged against: its squares fill with the version's judged against it, never short of them", async () => {
	const shop = await shopStarted();
	const read = new Set<string>();
	const standsOf = (name: string) => versionIn(shop, name)?.stands ?? [];
	const judgedIn = (name: string) =>
		standsOf(name).filter((each) => each === "judged").length;
	const tell = () => {
		const { progress } = versionIn(shop, "v1") ?? {};
		if (progress?.doing === "judging")
			read.add(`${judgedIn("original")} beside ${judgedIn("v1")}`);
	};
	const watching = setInterval(tell, 1);
	await shop.judged(
		shop.tryIt(shop.worktree("a", SOONER), { cases: "4", replays: "1" }),
	);
	clearInterval(watching);
	expect(standsOf("original")).toEqual(standsOf("v1"));
	expect(judgedIn("original")).toBe(4);
	// at every look, as many as the version's
	expect(read.size).toBeGreaterThan(0);
	for (const each of read) expect(each).toMatch(/^(\d+) beside \1$/);
	// it was judged against no other replay of its own
	expect(versionIn(shop, "original")?.itself).toBeUndefined();
});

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
	expect(versionIn(shop, "v2")?.decided?.kind).toBe("not confirmed");
	expect(seen(shop).best?.version).toBe("v1");
	// one kept from when there were two words reads by its reason
	shop.records.decisions.add(1, {
		version: "v2",
		kind: "not confirmed",
		reason: "no clear difference: says when",
	});
	expect(versionIn(shop, "v2")?.decided?.kind).toBe("can't tell");
	expect(seen(shop).best?.version).toBe("v1");
});

test("a version is read on its final check from the moment its judges are asked, one that does not confirm it too", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const made = shop.worktree("a", "it comes");
	await shop.judged(shop.tryIt(made));
	expect(versionIn(shop, "v1")?.confirmation).toBeUndefined();
	const told = new Set<string>();
	const watching = setInterval(() => {
		const { confirmation, progress, decided } = versionIn(shop, "v1") ?? {};
		if (progress && !decided)
			told.add(`${progress.doing} ${confirmation === undefined}`);
	}, 1);
	await shop.judged(shop.confirm(made, "8"));
	clearInterval(watching);
	expect(told).toContain("judging false");
	expect(told).not.toContain("replaying false");
	const its = versionIn(shop, "v1");
	expect(its?.decided?.kind).toBe("not confirmed");
	const read = seen(shop).comparisons.find(({ n }) => n === its?.confirmation);
	expect(read).toMatchObject({ b: "v1", isConfirming: true });
});

test("T51: a version better only on a question that must not get worse is never the best", async () => {
	const shop = await shopStarted();
	// says when as the original's (Monday as far in), kinder: better on kind alone
	await shop.judged(
		shop.tryIt(shop.worktree("a", "thank, sorry, comes Monday")),
	);
	const kind = seen(shop).comparisons[0]?.verdicts.find(
		({ reading }) => reading === "kind",
	);
	expect(kind?.standing).toBe("better");
	expect(seen(shop).best).toBeUndefined();
});

test("T116d: the brief's status lines: the instance idle, the running experiment's stage and judge files waiting, the budget left", async () => {
	const shop = await shopStarted();
	expect(Overview.briefLines(shop.records)).toEqual([
		"instance: idle",
		// V8-9, D5-1: no line at work: never running
		"experiment exp:1 idle: no version tried yet",
	]);
	expect(budgetBriefLine(shop.records)).toBe(
		"budget: $49.99 left today of $50.00",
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
		waiting = Overview.briefLines(shop.records);
	}
	// read as the judge files are drawn: the fixture's records keep their own clock
	const drawnAt = seen(shop).stage?.times?.at(-1)?.startedAt as string;
	setSystemTime(new Date(Date.parse(drawnAt) + 1_000));
	waiting = Overview.briefLines(shop.records);
	setSystemTime();
	expect(waiting[0]).toBe("instance: busy · exp:1, below");
	// T150: no estimate before 2 are in; T149: the time so far since its judge files were drawn
	expect(waiting[1]).toMatch(
		/^experiment exp:1 running: judging v1 · 0 of 18 replays judged, estimating… · (under a minute|\d+ min|\d+ h( \d+ min)?) so far · 8 judge files waiting \(4 of original, 4 of v1\): gbench judge --panel$/,
	);
	expect(waiting).toHaveLength(2);
	await shop.judged(trying);
}, 20_000);

test("V5-m12: bare gbench's experiment line says stopped once: in its state word, the cause after it", async () => {
	const shop = await shopStarted();
	Halts.note(shop.records, "try", {
		exit: EXIT.failed,
		text: "2 judge files and no judging panel asked",
		next: ["gbench judge"],
	});
	const [, line = ""] = Overview.briefLines(shop.records);
	expect(line).toBe(
		"experiment exp:1 stopped: no version tried yet · 2 judge files and no judging panel asked",
	);
	expect(line.match(/stopped/g)).toHaveLength(1);
});

test("D4-9: judge files of several versions waiting say how many each, so a stopped line's own count is found in them", async () => {
	const { judgeFilesWaitingWords } = await import("./reading/overview");
	expect(judgeFilesWaitingWords([{ version: "v2", files: 4 }])).toBe(
		"4 judge files waiting: gbench judge --panel",
	);
	expect(
		judgeFilesWaitingWords([
			{ version: "v2", files: 92 },
			{ version: "v1", files: 3 },
		]),
	).toBe("95 judge files waiting (92 of v2, 3 of v1): gbench judge --panel");
});
