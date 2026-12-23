// Fix round 2 (V2-28, V2-29, V2-20): the stage says what is true. A count all in is done, even while the line goes on;
// judge files waiting are said on the stage the page shows, the same words the brief prints; a version confirmed by
// finish has its held-back check done.
import { expect, test } from "bun:test";
import { Compare } from "../compare";
import { Overview } from "./overview";
import { shopWith } from "./shop.fixture";

const FIRST = "Monday it comes, thank you";

test("V2-28, V2-29: the original's replays all in read replayed while start waits on its judges; the files waiting said on the stage, as the brief says them", async () => {
	const shop = shopWith({ conversations: 24 });
	const line = shop.start();
	for (let i = 0; i < 300; i++) {
		await Bun.sleep(20);
		const running = shop.records.experiments.running();
		if (running && Compare.filesToJudge(shop.records, running.n).length) break;
	}
	const [experiment] = Overview.of(shop.records).experiments;
	const original = experiment?.versions.find((each) => each.original);
	expect(original?.stage?.words).toBe("original replayed");
	expect(experiment?.stage?.words).toBe("original replayed");
	expect(experiment?.stage?.waiting).toMatch(
		/^\d+ judge files waiting: gbench judge$/,
	);
	// the brief's line is the stage's words and its waiting, one source
	expect(Overview.briefLines(shop.records).join("\n")).toContain(
		`experiment exp:1 running: ${experiment?.stage?.words} · ${experiment?.stage?.waiting}`,
	);
	await shop.judged(line);
	expect(Overview.of(shop.records).experiments[0]?.stage?.waiting).toBe(
		undefined,
	);
}, 60_000);

test("V2-20: after finish confirms a version, its held-back check is done, never left at judging", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	await shop.judged(shop.confirm(worktree));
	const v1 = Overview.of(shop.records).experiments[0]?.versions.find(
		(each) => each.name === "v1",
	);
	expect(v1?.stage).toMatchObject({ at: 4, words: "held-back check done" });
	expect(v1?.stage?.done).toBe(v1?.stage?.of);
}, 60_000);

test("SH3-3: a stop for no judging agent is gone once the files are answered and judge finds nothing left; the brief in the experiment's own numbering", async () => {
	const { judgeVerbOf } = await import("./judge-verb");
	const { writeFileSync } = await import("node:fs");
	const { join } = await import("node:path");
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	// a second experiment: its first version is kept as v2 and shown as its own v1
	const other = join(shop.folder, "other.yaml");
	writeFileSync(other, (await import("./shop.fixture")).FILE);
	await shop.judged(shop.start({}, other));
	const tried = shop.tryIt(shop.worktree("b", "it comes Monday, thanks"));
	// no judging agent: the line stops after the shop's wait, exit 4
	const stopped = await tried;
	expect(stopped.exit).toBe(4);
	// as the instance's route notes each line's answer
	(await import("./halts")).Halts.note(
		shop.records,
		"try",
		"gbench try b",
		stopped,
	);
	const said = () => Overview.briefLines(shop.records).join("\n");
	expect(said()).toContain("no judging agent asked");
	// a judging agent comes afterwards: the files handed out and answered, read in
	const { answerJudgeFile } = await import("./shop.fixture");
	const handed = await judgeVerbOf({ answerMs: 500, startMs: 100 })(
		shop.context,
	);
	for (const file of (handed.data as { files?: string[] }).files ?? [])
		answerJudgeFile(file);
	Compare.readJudgesNow(shop.records);
	expect(
		Compare.filesToJudge(
			shop.records,
			shop.records.experiments.running()?.n ?? 0,
		),
	).toEqual([]);
	const [experiment] = Overview.of(shop.records).experiments;
	expect(experiment?.stage?.halt).toBeUndefined();
	expect(said()).not.toContain("stopped:");
	expect(said()).not.toContain("v2");
	expect(said()).toContain("v1 judged");
}, 60_000);

test("W-5: a version's round never takes the stage backwards: the last version's end, then its replays, then its judges; the version listed from its round's start", async () => {
	const shop = shopWith({ conversations: 12 });
	await shop.judged(shop.start());
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	const said: string[] = [];
	const look = () => {
		const [experiment] = Overview.of(shop.records).experiments;
		const words = experiment?.stage?.words ?? "";
		if (
			words.includes("v2") &&
			!experiment?.versions.some(({ name }) => name === "v2")
		)
			said.push(`${words}, v2 unlisted`);
		if (said.at(-1) !== words) said.push(words);
	};
	shop.ways.onReplay = look;
	const watching = setInterval(look, 1);
	const line = shop.judged(shop.tryIt(shop.worktree("b", "Monday it comes")));
	look();
	await line;
	clearInterval(watching);
	look();
	const rank = (words: string) =>
		[
			/^v1 judged/,
			/^replaying v2/,
			/^v2 replayed/,
			/^judging v2/,
			/^v2 judged/,
		].findIndex((each) => each.test(words));
	expect(said.filter((words) => rank(words) < 0)).toEqual([]);
	const ranks = said.map(rank);
	expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
	expect(said.at(-1)).toBe("v2 judged");
}, 60_000);

/** The running experiment's stage words, as the page reads them, said alike by bare gbench's brief. */
function stageWordsBoth(shop: ReturnType<typeof shopWith>): string {
	const words = Overview.of(shop.records).experiments[0]?.stage?.words ?? "";
	expect(Overview.briefLines(shop.records).join("\n")).toContain(words);
	return words;
}

test("W-3, D4-2, V8-1, C3-3: replays none in for far longer than they took say no progress and the log that helps before the run limit; slow is not stuck", async () => {
	const { setSystemTime } = await import("bun:test");
	// the records' clock the system's: a replay in at a moved clock is in at that time
	const shop = shopWith({ conversations: 6, clock: () => new Date() });
	await shop.judged(shop.start());
	const gates: (() => void)[] = [];
	const made = shop.ways.sender;
	shop.ways.sender = (records, reach) => {
		const sender = made?.(records, reach) as NonNullable<
			ReturnType<NonNullable<typeof made>>
		>;
		return {
			...sender,
			replay: async (...args: Parameters<typeof sender.replay>) => {
				await new Promise<void>((pass) => gates.push(pass));
				return sender.replay(...args);
			},
		};
	};
	const inFlightOf = async (count: number) => {
		for (let i = 0; i < 300 && gates.length < count; i++) await Bun.sleep(10);
		expect(gates.length).toBe(count);
	};
	const t0 = Date.now();
	setSystemTime(new Date(t0));
	const line = shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	try {
		// the first in after 2 min, the others held: none in since
		await inFlightOf(1);
		setSystemTime(new Date(t0 + 2 * 60_000));
		gates.shift()?.();
		await inFlightOf(4);
		// D4-2: none in for a minute, no estimate; the in flight counted from the last one in, growing with the clock
		setSystemTime(new Date(t0 + 3 * 60_000));
		expect(stageWordsBoth(shop)).toBe(
			"replaying v1 · 1 of 18 replays · 4 in flight for 1 min",
		);
		setSystemTime(new Date(t0 + 4 * 60_000));
		expect(stageWordsBoth(shop)).toBe(
			"replaying v1 · 1 of 18 replays · 4 in flight for 2 min",
		);
		// C3-3, V8-1: none in for 3 min, a while before a replay's run limit would end the line: no progress, the server's
		// log to read, those out still counted
		setSystemTime(new Date(t0 + 5 * 60_000));
		expect(stageWordsBoth(shop)).toMatch(
			/^replaying v1 · 1 of 18 replays, no progress for 3 min( · its server's log: .+)? · 4 in flight$/,
		);
	} finally {
		setSystemTime();
		for (;;) {
			for (const pass of gates.splice(0)) pass();
			const settled = await Promise.race([
				line.then(() => true),
				Bun.sleep(20).then(() => false),
			]);
			if (settled) break;
		}
	}
}, 60_000);

test("W-3: judging with no judgment in for minutes says stalled, waiting on the judging agent, and its line", async () => {
	const { setSystemTime } = await import("bun:test");
	const shop = shopWith({ conversations: 6 });
	await shop.judged(shop.start());
	const line = shop.tryIt(shop.worktree("a", FIRST));
	for (let i = 0; i < 300; i++) {
		await Bun.sleep(20);
		const running = shop.records.experiments.running();
		if (running && Compare.filesToJudge(shop.records, running.n).length) break;
	}
	// stalled is as of the count's last move in the records: here its judge files drawn, on the fixture's clock
	const t0 = Date.parse(
		Overview.stageNow(shop.records)?.times?.at(-1)?.startedAt as string,
	);
	setSystemTime(new Date(t0));
	try {
		expect(stageWordsBoth(shop)).toMatch(
			/^judging v1 · 0 of \d+ judgments, estimating…$/,
		);
		setSystemTime(new Date(t0 + 4 * 60_000));
		expect(stageWordsBoth(shop)).toMatch(
			/^judging v1 · 0 of \d+ judgments, estimating…$/,
		);
		setSystemTime(new Date(t0 + 6 * 60_000));
		expect(stageWordsBoth(shop)).toMatch(
			/^judging v1 · 0 of \d+ judgments · stalled 6 min on the judging agent: gbench judge$/,
		);
	} finally {
		setSystemTime();
	}
	await shop.judged(line);
}, 60_000);

/** Every stage the page and bare gbench read now: the experiment's, and each of its versions'. */
function stagesNow(shop: ReturnType<typeof shopWith>) {
	const [experiment] = Overview.of(shop.records).experiments;
	return [
		experiment?.stage,
		...(experiment?.versions ?? []).map((each) => each.stage),
	].filter((stage) => stage !== undefined);
}

test("try --replays above the experiment's count: the stage reads k of the new total from its first replay, never done past of", async () => {
	const shop = shopWith({ conversations: 6 });
	await shop.judged(shop.start());
	const before = shop.records.experiments.running()?.setup.replays ?? 0;
	const asked = before + 3;
	const total = shop.cases().length * asked;
	const read: string[] = [];
	const overshoots: string[] = [];
	const look = () => {
		for (const stage of stagesNow(shop))
			if ((stage.done ?? 0) > (stage.of ?? 0))
				overshoots.push(`${stage.words}: ${stage.done} of ${stage.of}`);
		read.push(stageWordsBoth(shop));
	};
	shop.ways.onReplay = look;
	const line = shop.judged(
		shop.tryIt(shop.worktree("a", FIRST), { replays: String(asked) }),
	);
	await line;
	look();
	expect(overshoots).toEqual([]);
	const replaying = read.filter((words) => words.startsWith("replaying v1"));
	expect(replaying.length).toBeGreaterThan(0);
	for (const words of replaying)
		expect(words).toMatch(
			new RegExp(`^replaying v1 · \\d+ of ${total} replays`),
		);
}, 60_000);
