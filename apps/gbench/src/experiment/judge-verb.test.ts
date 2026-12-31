// The judging panel's side: it is given each file once, ends by itself when nothing is left, and is told when the line it was
// started beside was refused; an earlier line's refusal does not send it home.
import { afterEach, expect, setSystemTime, test } from "bun:test";
import type { VerbAnswer } from "@graph-bench/contracts";
import { judgeVerbOf, PANEL_STOPPED, PANEL_WAITING } from "./judge-verb";
import { judgingAgentBeside } from "./scored";
import { answerJudgeFile, FILE, type Shop, shopWith } from "./shop.fixture";
import { Work } from "./work";
import { working } from "./working";

/** A version's line typed in an experiment just started: it replays, then has files to judge. */
const trying = async (shop: Shop) => {
	await shop.start();
	const worktree = shop.worktree("a", "Monday");
	return { line: shop.tryIt(worktree), worktree };
};

afterEach(() => {
	setSystemTime();
});

test("waits for files, is given each once, and ends when nothing is left", async () => {
	const shop = shopWith();
	shop.ways.wait = { pollMs: 5, takenMs: 4_000, answerMs: 600 };
	const judge = judgeVerbOf({ answerMs: 2_000, startMs: 100 });
	const { line } = await trying(shop);
	const given = await judge(shop.context);
	expect(given.exit).toBe(0);
	expect(given.text).toContain("each by a fresh judge");
	expect(given.next).toEqual(["gbench judge"]);
	const { files } = given.data as { files: string[] };
	// the person's Activity says what is judged, never the judges' instructions nor their files
	expect(given.said).toBe(
		`${files.length} ${files.length === 1 ? "set" : "sets"} of answers handed to the judges`,
	);
	// those are out: another judging panel is given none of them
	const other = await judgeVerbOf({ answerMs: 50, startMs: 100 })(shop.context);
	expect(other.exit).toBe(3);
	expect(other.text).toContain("still with the judges");
	// just handed out: the judges are given their time, no hint yet
	expect(other.text).not.toContain("main session");
	expect(files.length).toBeGreaterThan(0);
	// nobody answers them: the line ends, saying so, and can be typed again
	const ended = await line;
	expect(ended.exit).toBe(3);
	expect(ended.text).toContain("taken and not answered");
	// C3-2-10: asked for and never answered: the likeliest why, and the judging panel's prompt from the main session
	expect(ended.text).toContain(
		`the judging panel may have ended, or can't launch judges; start it again: \``,
	);
	for (const file of files) answerJudgeFile(file);
	expect((await shop.judged(shop.tryIt("v1"))).exit).toBe(0);
});

test("C3-2-10: files handed out and unanswered past the judges' time: gbench judge says why, distinct from files nobody asked for", async () => {
	const shop = shopWith();
	shop.ways.wait = { pollMs: 5, takenMs: 4_000, answerMs: 600 };
	const { line } = await trying(shop);
	const given = await judgeVerbOf({ answerMs: 2_000, startMs: 100 })(
		shop.context,
	);
	expect(given.data).toHaveProperty("files");
	setSystemTime(new Date(Date.now() + 6 * 60_000));
	const unheard = await judgeVerbOf({ answerMs: 50, startMs: 100 })(
		shop.context,
	);
	expect(unheard.exit).toBe(3);
	expect(unheard.text).toContain(
		`still with the judges; no judge answered in 6 min: the judging panel may have ended, or can't launch judges; start it again: \``,
	);
	expect(unheard.text).not.toContain("no judging panel asked");
	await line;
});

test("with nothing under way it ends; a refusal before it came is an earlier line's, one since is its own", async () => {
	const shop = shopWith();
	const judge = judgeVerbOf({ answerMs: 2_000, startMs: 400 });
	const idle = await judge(shop.context);
	expect(idle).toMatchObject({ exit: 0, text: "nothing left to judge" });
	await shop.start();
	expect((await shop.tryIt("nowhere")).exit).toBe(2);
	const worktree = shop.worktree("a", "Monday");
	// the line it was started beside comes a moment later: it is still there for it
	shop.ways.wait = { pollMs: 5, takenMs: 400, answerMs: 400 };
	const beside = judge(shop.context);
	await Bun.sleep(150);
	const line = shop.tryIt(worktree);
	expect((await beside).data).toHaveProperty("files");
	await line;
	const refused = shopWith();
	const judgeBegan = performance.now();
	const waiting = judge(refused.context);
	await Bun.sleep(50);
	await refused.tryIt("nowhere");
	// V5-10b: the line it waited for was refused: it stops at once, nothing to judge from it, never the refused line as next
	const stopped = await waiting;
	expect(stopped.exit).toBe(0);
	expect(stopped.text).toStartWith(
		"nothing left to judge: gbench try nowhere was refused: ",
	);
	expect(stopped.next).not.toContain("gbench try nowhere");
	expect(stopped.next).not.toContain("gbench judge");
	expect(performance.now() - judgeBegan).toBeLessThan(1_500);
});

test("V5-10b, V5-10: a line refused after the judge came stops it at once with the refusal's own next; one refused before is an earlier line's", async () => {
	const shop = shopWith();
	await shop.start();
	const nowhere = () => shop.start({ wait: "soon" });
	const refusal = async () =>
		working(shop.context, "start", "gbench start a.yaml", async () => ({
			...(await nowhere()),
			text: "refused: over the budget",
			next: ["gbench budget 5"],
		}));
	const judgeBegan = performance.now();
	const waiting = judgeVerbOf({ answerMs: 5_000, startMs: 3_000 })(
		shop.context,
	);
	await Bun.sleep(30);
	const refused = await refusal();
	expect(refused.exit).toBe(2);
	const stopped = await waiting;
	expect(stopped.exit).toBe(0);
	expect(stopped.text).toContain("was refused: refused: over the budget");
	expect(stopped.next).toEqual(["gbench budget 5"]);
	expect(performance.now() - judgeBegan).toBeLessThan(2_500);
	const answer = await judgeVerbOf({ answerMs: 2_000, startMs: 100 })(
		shop.context,
	);
	expect(answer).toMatchObject({ exit: 0, text: "nothing left to judge" });
	expect(answer.next).not.toContain("gbench start a.yaml");
}, 60_000);

test("T116c: a judge started before its line has files waits for them, then judges; nothing pending and no line running, nothing left", async () => {
	const shop = shopWith();
	const judge = judgeVerbOf({ answerMs: 5_000, startMs: 50, pollMs: 20 });
	// the line begins and its judge right beside it, long before its first file: it waits past its start grace
	const { line } = await trying(shop);
	const early = judge(shop.context);
	expect((await early).data).toHaveProperty("files");
	for (const file of ((await early).data as { files: string[] }).files)
		answerJudgeFile(file);
	expect((await shop.judged(line)).exit).toBe(0);
	const ended = await judge(shop.context);
	expect(ended).toMatchObject({ exit: 0, text: "nothing left to judge" });
	// D2-11: judging ended with nothing left, after files were judged: the person's Activity says so
	expect(ended).not.toHaveProperty("unsaid");
});

test("D2-11: a judging panel beside a line that handed out no file ends with nothing left, and no Activity row says so", async () => {
	const shop = shopWith();
	const idle = await judgeVerbOf({ answerMs: 2_000, startMs: 50 })(
		shop.context,
	);
	expect(idle).toMatchObject({
		exit: 0,
		text: "nothing left to judge",
		unsaid: true,
	});
});

test("T116c: every line that judges says the judging panel's line once at its start, the same line again too", async () => {
	const shop = shopWith();
	const said: string[] = [];
	shop.context.say = (line) => said.push(line);
	const beside = judgingAgentBeside();
	const count = () => said.filter((line) => line === beside).length;
	await shop.start();
	const worktree = shop.worktree("a", "Monday");
	await shop.judged(shop.tryIt(worktree, { cases: "6" }));
	expect(count()).toBe(1);
	await shop.judged(shop.tryIt(worktree));
	expect(count()).toBe(2);
	await shop.judged(shop.confirm(worktree, "6"));
	expect(count()).toBe(3);
});

test("files no judge answers are handed out three times, ten minutes apart, then given up by name: the line answers on what is in, saying so, and the judging panel ends, exit 1", async () => {
	const shop = shopWith();
	const judge = judgeVerbOf({ answerMs: 2_000, startMs: 100 });
	shop.context.notes = [];
	const { line } = await trying(shop);
	let files: string[] = [];
	for (let times = 1; times <= 3; times++) {
		({ files } = (await judge(shop.context)).data as { files: string[] });
		expect(files.length).toBeGreaterThan(0);
		setSystemTime(new Date(Date.now() + 11 * 60_000));
	}
	const ended = await line;
	expect(ended.exit).toBe(0);
	expect(ended.text).toStartWith("exp:1 · v1 · ");
	const [note = ""] = shop.context.notes;
	expect(note).toStartWith(
		`${files.length} judge files given up, each handed to three judges with no answer that can be read: ${files.join(", ")}. Read on the answers there are; gbench try `,
	);
	expect(note).toEndWith(" hands them to three more");
	// nothing is handed out behind it
	const after = await judge(shop.context);
	expect(after).toMatchObject({ exit: 1, next: ["gbench show"] });
	expect(after.text).toContain(files[0] as string);
	expect((await shop.judged(shop.tryIt("v1"))).exit).toBe(0);
});

test("an experiment finished and judged: nothing left to judge, the bench started anew or not (T45)", async () => {
	const shop = shopWith();
	await shop.start();
	const done = await shop.judged(shop.tryIt(shop.worktree("a", "Monday")));
	expect(done.exit).toBe(0);
	Work.forget(shop.records);
	expect(
		await judgeVerbOf({ answerMs: 2_000, startMs: 50 })(shop.context),
	).toMatchObject({ exit: 0, text: "nothing left to judge" });
});

test("T47: the line the judging panel waits for is the line as typed, never with the key that tells it apart", async () => {
	const shop = shopWith();
	const refused: VerbAnswer = {
		kind: "finish",
		address: "gbench://shop",
		data: {},
		truncated: false,
		next: [],
		text: "refused: v2 is not there",
		exit: 2,
	};
	// the judge first: a refusal before it came is an earlier line's (V5-10)
	const waiting = judgeVerbOf({ answerMs: 2_000, startMs: 100 })(shop.context);
	await Bun.sleep(20);
	await working(
		shop.context,
		"finish",
		"gbench finish v2",
		async () => refused,
		{ key: "v2" },
	);
	expect(Work.ended(shop.records)?.line).toBe("gbench finish v2");
	expect((await waiting).text).toContain(
		"gbench finish v2 was refused: refused: v2 is not there",
	);
});

test("m3: judge answers within its own bound, never a poll past it", async () => {
	const shop = shopWith();
	// a line under way, nothing to judge: the judge waits to its bound
	const began = performance.now();
	const held = Work.done(shop.context, "gbench try a", () =>
		Bun.sleep(1_500).then(
			() => ({ text: "done", exit: 0, next: [] }) as unknown as VerbAnswer,
		),
	);
	const answer = await judgeVerbOf({
		answerMs: 1_000,
		startMs: 60_000,
		pollMs: 900,
	})(shop.context);
	const tookMs = performance.now() - began;
	expect(answer.exit).toBe(3);
	expect(tookMs).toBeLessThan(1_200);
	await held;
});

test("V5-1: the line stopped for no judging panel, its files answered afterwards: judge says nothing is left, exit 0, at once", async () => {
	const { Compare } = await import("../compare");
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	// no judging panel beside it: the line stops, exit 4
	const stopped = await shop.tryIt(
		shop.worktree("a", "Monday it comes, thank you"),
	);
	expect(stopped.exit).toBe(4);
	expect(stopped.text).toContain("no judging panel asked");
	const judge = judgeVerbOf({ answerMs: 3_000, startMs: 100 });
	const handed = await judge(shop.context);
	for (const file of (handed.data as { files?: string[] }).files ?? [])
		answerJudgeFile(file);
	Compare.readJudgesNow(shop.records);
	const began = performance.now();
	const after = await judge(shop.context);
	expect(after).toMatchObject({ exit: 0, text: "nothing left to judge" });
	expect(after.next).toEqual(["gbench show"]);
	expect(performance.now() - began).toBeLessThan(2_000);
}, 60_000);

test("C3-4: a judging panel that asked during the line, slow to ask again, is never taken for none: the line waits for it", async () => {
	const shop = shopWith();
	shop.ways.wait = { pollMs: 5, takenMs: 300, answerMs: 4_000 };
	const { line } = await trying(shop);
	await Bun.sleep(20);
	// the judging panel asked at the line's start, then is busy (its judges of an earlier set coming back) past the 60 s
	Work.judgeAsked(shop.records);
	await Bun.sleep(700);
	const answer = await shop.judged(line);
	expect(answer.text).not.toContain("no judging panel asked");
	expect(answer.exit).toBe(0);
});

test("C3-4: an agent takes files and dies: another asks, waits out the lease, and is given the same files", async () => {
	const shop = shopWith();
	shop.ways.wait = { pollMs: 5, takenMs: 4_000, answerMs: 20 * 60_000 };
	const { line } = await trying(shop);
	const taken = (
		(await judgeVerbOf({ answerMs: 2_000, startMs: 100 })(shop.context))
			.data as { files: string[] }
	).files;
	// within the lease: still with the judges
	const early = await judgeVerbOf({ answerMs: 50, startMs: 100 })(shop.context);
	expect(early.exit).toBe(3);
	setSystemTime(new Date(Date.now() + 11 * 60_000));
	const again = await judgeVerbOf({ answerMs: 2_000, startMs: 100 })(
		shop.context,
	);
	expect((again.data as { files: string[] }).files).toEqual(taken);
	for (const file of taken) answerJudgeFile(file);
	expect((await line).exit).toBe(0);
});

test("C3-4: files an earlier line gave up are not said while another line runs: its own are waited for", async () => {
	const shop = shopWith();
	const judge = judgeVerbOf({ answerMs: 2_000, startMs: 100 });
	const { line } = await trying(shop);
	for (let times = 1; times <= 3; times++) {
		await judge(shop.context);
		setSystemTime(new Date(Date.now() + 11 * 60_000));
	}
	expect((await line).exit).toBe(0);
	const held = Work.done(shop.context, "gbench try a", () =>
		Bun.sleep(1_500).then(
			() => ({ text: "done", exit: 0, next: [] }) as unknown as VerbAnswer,
		),
	);
	const answer = await judgeVerbOf({ answerMs: 500, startMs: 100 })(
		shop.context,
	);
	expect(answer.text).not.toContain("still with the judges");
	expect(answer.text).toStartWith("waiting for the line's next files");
	expect(answer.exit).toBe(3);
	await held;
});

test("J-1: wave 1 answered, the line still at work, the list empty: judge waits for the line's next files, exit 3, never nothing left; wave 2 is handed to it", async () => {
	const shop = shopWith();
	let wave2 = () => {};
	const held = Work.done(
		shop.context,
		"gbench start experiment.yaml",
		async () => {
			Work.says(shop.records, "replaying v2");
			await new Promise<void>((done) => {
				wave2 = done;
			});
			return { text: "done", exit: 0, next: [] } as unknown as VerbAnswer;
		},
	);
	await Bun.sleep(10);
	const between = await judgeVerbOf({ answerMs: 200, startMs: 50 })(
		shop.context,
	);
	expect(between).toMatchObject({
		exit: 3,
		text: "waiting for the line's next files: replaying v2; run gbench judge again",
		next: ["gbench judge"],
	});
	wave2();
	await held;
});

test("J-1: the bench ends mid-line, wave 1 answered: judge waits for the line run again, never nothing left; run again, it hands wave 2", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday")));
	const line = "gbench start experiment.yaml";
	let release = () => {};
	const cut = Work.done(shop.context, line, async () => {
		await new Promise<void>((done) => {
			release = done;
		});
		return { text: "done", exit: 0, next: [] } as unknown as VerbAnswer;
	});
	await Bun.sleep(10);
	// the bench ended under the line: what it held in memory is gone, the records say a line was under way
	Work.forget(shop.records);
	const waited = await judgeVerbOf({ answerMs: 300, startMs: 50, pollMs: 10 })(
		shop.context,
	);
	expect(waited).toMatchObject({
		exit: 3,
		text: `waiting for the line's next files: ${line} was under way when the bench ended; run gbench judge again once ${line} runs`,
		next: [line, "gbench judge"],
	});
	release();
	await cut;
	// run again with a question asked anew: its files, wave 2, go to the judging panel still in its loop
	shop.write(FILE.replace("would you rather receive", "would you rather get"));
	await shop.start();
	const again = shop.tryIt("v1");
	const handed = await judgeVerbOf({ answerMs: 5_000, startMs: 50 })(
		shop.context,
	);
	expect(handed.data).toHaveProperty("files");
	for (const file of (handed.data as { files: string[] }).files)
		answerJudgeFile(file);
	expect((await shop.judged(again)).exit).toBe(0);
}, 60_000);

test("J-1: files that appear while the judging panel is still in its loop (its judges of the last wave out) never stop the line for no agent", async () => {
	const shop = shopWith();
	shop.ways.wait = { pollMs: 5, takenMs: 300, answerMs: 4_000 };
	// it asked before this line began, and was never told nothing is left
	Work.judgeAsked(shop.records);
	await Bun.sleep(20);
	const { line } = await trying(shop);
	await Bun.sleep(700);
	const answer = await shop.judged(line);
	expect(answer.text).not.toContain("no judging panel asked");
	expect(answer.exit).toBe(0);
});

test("the panel is told of an experiment while its line has files no judge has; one stopped short stops the line with its reason, the same line goes on, those files free at once", async () => {
	const shop = shopWith();
	shop.ways.wait = { pollMs: 5, takenMs: 4_000, answerMs: 4_000 };
	const judge = judgeVerbOf({ answerMs: 2_000, startMs: 100 });
	const dataOf = async (flags = {}) =>
		(await judge(shop.context, { flags })).data as {
			files: string[];
			experiments: number[];
		};
	const waiting = async () =>
		(await dataOf({ [PANEL_WAITING]: true })).experiments;
	const { line, worktree } = await trying(shop);
	while (!(await waiting()).length) await Bun.sleep(5);
	expect(await waiting()).toEqual([1]);
	const { files } = await dataOf();
	// all with the judges
	expect(await waiting()).toEqual([]);
	// the bench stopped with files out: the next panel, just started, has them at once
	const { experiments } = await dataOf({ [PANEL_WAITING]: "first" });
	expect(experiments).toEqual([1]);
	expect((await dataOf()).files).toEqual(files);
	await dataOf({ [PANEL_STOPPED]: "not logged in" });
	const stopped = await line;
	expect(stopped.exit).toBe(4);
	expect(stopped.text).toContain(
		"not judged, no result to read yet: not logged in",
	);
	// no line at work: what it left is asked of nobody
	expect(await waiting()).toEqual([]);
	const again = shop.tryIt(worktree);
	while (!(await waiting()).length) await Bun.sleep(5);
	expect((await dataOf()).files).toEqual(files);
	for (const file of files) answerJudgeFile(file);
	expect((await again).exit).toBe(0);
});
