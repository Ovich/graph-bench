// S40.2: what goes on on an experiment, since when and how far, from the moment its line is typed: getting ready, each
// replay out and the next one, its judges, those nobody asks for, its app being played; nothing at rest.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import type { NowDoing, VerbRequest } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { judgeVerbOf } from "./judge-verb";
import { Overview } from "./reading/overview";
import { answerJudgeFile, FILE, type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

// git runs several times a version
setDefaultTimeout(60_000);

const open: Shop[] = [];
const startedWith = async (conversations: number) => {
	const shop = shopWith({ conversations });
	open.push(shop);
	await shop.start();
	return shop;
};
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

const SOONER = "thank you, Monday it comes";
const nowOf = ({ records }: Shop): NowDoing | undefined =>
	Overview.of(records).experiments[0]?.now;
/** Once it says so; fails when it never does. */
async function until(
	shop: Shop,
	what: NowDoing["what"] | undefined,
): Promise<NowDoing | undefined> {
	for (let at = 0; at < 800; at++) {
		const now = nowOf(shop);
		if (now?.what === what) return now;
		await Bun.sleep(5);
	}
	throw new Error(`never ${what}: ${JSON.stringify(nowOf(shop))}`);
}
const judge = judgeVerbOf({ answerMs: 2_000, startMs: 150, pollMs: 5 });
const filesAsked = async ({ context }: Shop): Promise<string[]> =>
	((await judge(context)).data as { files?: string[] } | undefined)?.files ??
	[];

test("from the typed line on: getting ready, then each replay out with the one that goes next, how far, since when", async () => {
	const shop = await startedWith(2);
	expect(nowOf(shop)).toBeUndefined();
	const folder = shop.worktree("a", SOONER);
	const seen: NowDoing[] = [];
	shop.ways.onReplay = () => {
		const now = nowOf(shop);
		if (now) seen.push(now);
	};
	const typedAt = Date.now();
	const line = shop.tryIt(folder, { cases: "2" });
	const ready = nowOf(shop);
	expect(ready).toMatchObject({ what: "getting ready" });
	expect(ready).not.toContainAnyKeys(["done", "of", "replays"]);
	expect(ready?.line?.typed).toStartWith("gbench try ");
	for (const at of [ready?.since, ready?.line?.at])
		expect(Date.parse(at ?? "")).toBeGreaterThanOrEqual(typedAt);
	await shop.judged(line);

	expect(seen.length).toBeGreaterThan(6);
	expect(seen.every(({ what }) => what === "replaying")).toBe(true);
	// one step: its clock runs on from replay to replay, and began after the line did
	expect(new Set(seen.map(({ since }) => since)).size).toBe(1);
	expect(Date.parse(seen[0]?.since ?? "")).toBeGreaterThanOrEqual(
		Date.parse(seen[0]?.line?.at ?? ""),
	);
	const done = seen.map((each) => each.done ?? -1);
	expect(done).toEqual([...done].sort((one, other) => one - other));
	for (const { on, of, replays = [] } of seen) {
		expect(["original", "v1"]).toContain(on ?? "");
		expect(of).toBe(6);
		expect(replays.some(({ is }) => is === "running")).toBe(true);
		expect(
			replays.filter(({ is }) => is === "next").length,
		).toBeLessThanOrEqual(1);
		for (const each of replays) {
			expect(each.case).toMatch(/^r[12]$/);
			expect([1, 2, 3]).toContain(each.replay);
		}
	}
	expect(
		seen.some(({ replays }) => replays?.some(({ is }) => is === "next")),
	).toBe(true);
	expect(seen.at(-1)?.replays?.some(({ is }) => is === "next")).toBe(false);
	expect(nowOf(shop)).toBeUndefined();
});

test("a look at one case is said by its commit: it has no number, nor a count", async () => {
	const shop = await startedWith(2);
	const seen: NowDoing[] = [];
	shop.ways.onReplay = () => {
		const now = nowOf(shop);
		if (now) seen.push(now);
	};
	await shop.tryIt(shop.worktree("a", SOONER), { only: "r1" });
	const commit = shop.records.versions.get("v1")?.commit.slice(0, 7);
	expect(seen.length).toBeGreaterThan(0);
	for (const now of seen) {
		expect(now).toMatchObject({ what: "replaying", on: commit });
		expect(now.of).toBeUndefined();
	}
});

test("its judges: nobody asks, it waits for a judge; asked, it is judging, each replay to judge named until its last criterion is in", async () => {
	const shop = await startedWith(2);
	const line = shop.tryIt(shop.worktree("a", SOONER), { cases: "2" });
	const waiting = await until(shop, "waiting for a judge");
	expect(waiting).toMatchObject({ on: "v1", done: 0, of: 6 });
	expect(waiting?.replays).toHaveLength(6);
	expect(waiting?.replays).toContainEqual({
		on: "v1",
		case: "r1",
		replay: 3,
		is: "to judge",
	});
	expect(waiting?.line).toBeDefined();

	let judged = 0;
	for (let isOver = false; !isOver; ) {
		const files = await filesAsked(shop);
		for (const file of files) {
			expect(nowOf(shop)?.what).toBe("judging");
			answerJudgeFile(file);
			// as the judge watch takes it in: what is under way only counts it
			Compare.readJudgesNow(shop.records);
			const now = nowOf(shop);
			if (now?.on !== "v1") continue;
			expect(now.done ?? 0).toBeGreaterThanOrEqual(judged);
			judged = now.done ?? 0;
			expect(now.replays).toHaveLength(6 - judged);
		}
		isOver = !files.length;
	}
	expect(judged).toBeGreaterThan(0);
	await line;
	expect(nowOf(shop)).toBeUndefined();
});

test("a line that ended on judge files nobody took still waits for a judge, with no line at work", async () => {
	const shop = await startedWith(2);
	const { wait } = shop.ways;
	shop.ways.wait = { pollMs: 5, takenMs: 50, answerMs: 50 };
	await shop.tryIt(shop.worktree("a", SOONER), { cases: "2" });
	const now = nowOf(shop);
	expect(now).toMatchObject({
		what: "waiting for a judge",
		on: "v1",
		done: 0,
		of: 6,
	});
	expect(now).not.toHaveProperty("line");
	shop.ways.wait = wait;
	await shop.judged(shop.tryIt("v1"));
	expect(nowOf(shop)).toBeUndefined();
});

test("the feed moves as a line begins, sends and ends, with nothing recorded meanwhile", async () => {
	const shop = await startedWith(1);
	const marks = new Set([Overview.markOf(shop.records)]);
	const line = shop.tryIt(shop.worktree("a", SOONER), { cases: "1" });
	marks.add(Overview.markOf(shop.records));
	expect(marks.size).toBe(2);
	await shop.judged(line);
	marks.add(Overview.markOf(shop.records));
	expect(marks.size).toBe(3);
});

/** The Activity's rows of a line's steps, and `show`'s line of what goes on. */
const rowsOf = ({ records }: Shop): string[] =>
	records.activity.tail(100).map(({ text }) => text);
const nowLineOf = ({ context, folder }: Shop): string | undefined =>
	showExperiment(context, {
		verb: "show",
		args: ["exp:1"],
		flags: {},
		folder,
	} as VerbRequest)
		.text.split("\n")
		.find((each) => each.startsWith("  now: "));

test("the page, the Activity and show say one thing from the typed line on, each step once in the Activity", async () => {
	const shop = await startedWith(2);
	const before = rowsOf(shop).length;
	const shown: (string | undefined)[] = [];
	shop.ways.onReplay = () => {
		shown.push(nowLineOf(shop));
	};
	const line = shop.tryIt(shop.worktree("a", SOONER), { cases: "2" });
	expect(nowLineOf(shop)).toBe("  now: getting ready · for under a minute");
	await until(shop, "waiting for a judge");
	expect(nowLineOf(shop)).toBe(
		"  now: waiting for a judge · v1 · 0 of 6 replays judged · for under a minute",
	);
	await shop.judged(line);
	expect(shown[0]).toStartWith("  now: replaying ");
	expect(nowLineOf(shop)).toBe("  now: nothing under way");
	expect(rowsOf(shop).slice(before)).toEqual([
		"getting ready",
		"getting original ready",
		"getting v1 ready",
		"replaying v1",
		"waiting for a judge · v1",
		"judging v1",
	]);
});

test("a line that ended with nobody to judge: show says what waits, and that its replays are kept", async () => {
	const shop = await startedWith(1);
	shop.ways.wait = { pollMs: 5, takenMs: 50, answerMs: 50 };
	await shop.tryIt(shop.worktree("a", SOONER), { cases: "1" });
	expect(nowLineOf(shop)).toMatch(
		/^ {2}now: waiting for a judge · v1 · 0 of 3 replays judged · for .+ · its replays are kept$/,
	);
});

test("the original's own replays: three a case, each to judge and counted, the third too, in show as on the page", async () => {
	const shop = shopWith({ conversations: 3 });
	open.push(shop);
	shop.write(
		FILE.replace(
			"    kind:",
			"    facts: { yes or no: Does it promise only what it can keep? }\n    kind:",
		),
	);
	await shop.start();
	const line = shop.tryIt("original", { cases: "3" });
	const waiting = await until(shop, "waiting for a judge");
	expect(waiting).toMatchObject({ on: "original", done: 0, of: 9 });
	expect(waiting?.replays?.map((each) => each.replay).sort()).toEqual([
		1, 1, 1, 2, 2, 2, 3, 3, 3,
	]);
	expect(nowLineOf(shop)).toContain(" · 0 of 9 replays judged · ");
	expect(Overview.of(shop.records).experiments[0]?.stage).toMatchObject({
		done: 0,
		of: 9,
	});
	await shop.judged(line);
	expect(nowOf(shop)).toBeUndefined();
});
