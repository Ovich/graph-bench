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
