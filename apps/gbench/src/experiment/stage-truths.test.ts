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
	await shop.judged(shop.finish(worktree));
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
