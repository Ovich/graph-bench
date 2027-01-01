// T149: each stage carries its times, from the records: show exp:N's stage lines, the bare status's time so far, the API's
// start and end. T150: one time left, told from the records' times, alike in the try line, show, the bare status and the API.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { join } from "node:path";
import type { OverviewExperiment, StageTimes } from "@graph-bench/contracts";
import { localTimeText } from "../lib/local-time";
import { type ExperimentRecord, Records } from "../records";
import { experimentsWholeResponse } from "./experiments-whole.fixture";
import { heldReplays } from "./reading/held-replays";
import { Overview } from "./reading/overview";
import {
	durationWords,
	replaysTimedOf,
	stageTimeLine,
	stageTimesOf,
	startTimesOf,
} from "./reading/stage-times";
import { type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";
import { Work } from "./work";

const SOONER = "Monday it comes, thank you";

const showOf = (shop: Shop) =>
	showExperiment(shop.context, {
		verb: "show",
		args: ["exp:1"],
		flags: {},
		folder: shop.folder,
	}).text;
const clockOf = (iso: string) => localTimeText(iso).slice(11);
const timesOf = (shop: Shop, version: string) =>
	(
		Overview.of(shop.records).experiments[0] as OverviewExperiment
	).versions.find((each) => each.name === version)?.stage?.times ?? [];

test("T149: each stage done carries its start and how long it took, in show and the API", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	const times = timesOf(shop, "v1");
	expect(times.map(({ name }) => name)).toEqual([
		"original replays",
		"v1 replays",
		"judging",
	]);
	for (const each of times) {
		expect(each.startedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
		expect(each.endedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
		expect(each.left).toBeUndefined();
	}
	const [original] = times as [
		StageTimes & { startedAt: string; endedAt: string },
	];
	// its start is its line's, until the first replay it sent
	const { start } =
		(
			Overview.of(shop.records).experiments[0] as OverviewExperiment
		).versions.find(({ name }) => name === "v1")?.stage ?? {};
	expect(start?.endedAt).toBe(original.startedAt);
	expect(Date.parse(start?.startedAt ?? "")).toBeLessThanOrEqual(
		Date.parse(original.startedAt),
	);
	expect(showOf(shop)).toContain(
		`  original replays · done · ${durationWords(Date.parse(original.endedAt) - Date.parse(original.startedAt))} · from ${clockOf(original.startedAt)}`,
	);
	// show's --json carries them alike: data.stage.times
	const shownData = showExperiment(shop.context, {
		verb: "show",
		args: ["exp:1"],
		flags: {},
		folder: shop.folder,
	}).data as { stage?: { times?: StageTimes[] } };
	expect(shownData.stage?.times).toEqual(
		(Overview.of(shop.records).experiments[0] as OverviewExperiment).stage
			?.times,
	);
	// the page's API carries them alike
	const api = (await experimentsWholeResponse(shop.records).json()) as {
		experiments: OverviewExperiment[];
	};
	expect(api.experiments[0]?.stage?.times).toEqual(
		(Overview.of(shop.records).experiments[0] as OverviewExperiment).stage
			?.times,
	);
}, 60_000);

test("D2-6: replays reused from an earlier experiment: their stage says how many, no time of this one's", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	const experiment = shop.records.experiments.list()[0] as ExperimentRecord;
	const held = heldReplays(shop.records, experiment).filter(
		(each) => each.version === "original",
	);
	// as exp:2 reads them: every one came in before it opened
	const later = { opened: "2999-01-01T00:00:00.000Z" };
	const timed = replaysTimedOf(shop.records, later, held);
	expect(timed).toMatchObject({ doneAt: [], reused: held.length });
	expect(timed.startedAt).toBeUndefined();
	const { times } = stageTimesOf(
		{
			at: 1,
			name: "original replays",
			doing: "replaying",
			done: held.length,
			of: held.length,
			timed,
		},
		false,
	);
	expect(times).toEqual({
		at: 1,
		name: "original replays",
		done: held.length,
		of: held.length,
		reused: held.length,
		// the box says since when
		reusedFrom: expect.any(String),
	});
	// its own experiment sent them: none reused
	expect(replaysTimedOf(shop.records, experiment, held).reused).toBeUndefined();
}, 60_000);

test("T149, T150: the stage under way: its count, time so far, start and time left with how it was told, alike in show, the bare status, the try line and the API; a new process says the same", async () => {
	const shop = shopWith();
	await shop.start();
	const seen: {
		times?: StageTimes;
		show: string;
		brief: string;
		doing: string;
		again?: StageTimes;
	}[] = [];
	shop.ways.onReplay = () => {
		const times = Overview.stageNow(shop.records)?.times?.at(-1);
		const again = Records.open(shop.folder, {
			home: join(shop.folder, ".."),
			clock: () => new Date(),
		});
		try {
			seen.push({
				times,
				show: showOf(shop),
				brief: Overview.briefLines(shop.records).join("\n"),
				doing: Work.doing(shop.records),
				again: Overview.stageNow(again)?.times?.at(-1),
			});
		} finally {
			again.close();
		}
	};
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	// v1's first, after the original's: before 2 are in, estimating
	expect(seen[1]?.times?.left).toEqual({
		words: "estimating…",
		how: "told once 2 replays are in",
	});
	expect(seen[1]?.doing).toEndWith(", estimating…");
	const later = seen.find(
		({ times }) => times?.left && times.left.words !== "estimating…",
	);
	const times = later?.times as StageTimes & {
		startedAt: string;
		left: { words: string; how: string };
	};
	expect(times).toMatchObject({ name: "v1 replays", at: 2 });
	expect(times.left.how).toMatch(
		/^\d+ replays? to go at [\d.]+ a minute \((the last 5 min|since it started)\)$/,
	);
	// show: the count, the time so far, since when, the time left and how it was told
	expect(later?.show).toMatch(
		new RegExp(
			`  v1 replays · ${times.done} of ${times.of} · (under a minute|\\d+ min|\\d+ h( \\d+ min)?) so far · since ${clockOf(times.startedAt)} · ${times.left.words}: ${times.left.how.replace(/[.()]/g, "\\$&")}`,
		),
	);
	// the bare status: the stage's words, its time left among them, and its time so far
	expect(later?.brief).toMatch(
		new RegExp(
			`experiment exp:1 running: replaying v1 · ${times.done} of ${times.of} replays, ${times.left.words} · (under a minute|\\d+ min|\\d+ h( \\d+ min)?) so far`,
		),
	);
	// the try line tells it from the same records' times
	expect(later?.doing.replace(/, \d at once$/, "")).toEndWith(
		`, ${times.left.words}`,
	);
	// a new process, reading the records alone, says the same
	expect(later?.again?.left).toEqual(times.left);
}, 60_000);

test("V8-8: a stage begun on an earlier line counts its time so far from this line's start and names the earlier one; one done over several lines says so, never one duration across them", () => {
	const at = (hhmm: string) => new Date(`2026-12-23T${hhmm}:00`).toISOString();
	const now = Date.parse(at("10:30"));
	expect(
		stageTimeLine(
			{
				at: 2,
				name: "v1 replays",
				done: 18,
				of: 480,
				startedAt: at("10:18"),
				lineStartedAt: at("10:24"),
				left: { words: "about 3 min left", how: "x" },
			},
			now,
		),
	).toBe(
		"v1 replays · 18 of 480 · 6 min so far · since 10:24 · begun 10:18 on an earlier line · about 3 min left: x",
	);
	expect(
		stageTimeLine({
			at: 2,
			name: "v1 replays",
			done: 480,
			of: 480,
			startedAt: at("10:18"),
			endedAt: at("10:34"),
			lines: 3,
		}),
	).toBe("v1 replays · done · over 3 lines · from 10:18 to 10:34");
	// the lines it took, from when each replay line began, by the records' clock
	const { times } = stageTimesOf(
		{
			at: 2,
			name: "v1 replays",
			doing: "replaying",
			done: 4,
			of: 4,
			timed: {
				startedAt: Date.parse(at("10:18")),
				doneAt: [at("10:19"), at("10:25"), at("10:33"), at("10:34")].map(
					Date.parse,
				),
			},
			linesBegan: [at("10:00"), at("10:18"), at("10:24"), at("10:32")].map(
				Date.parse,
			),
		},
		false,
	);
	expect(times.lines).toBe(3);
});

test("T149: a time the records lack (older ones) is not said, never guessed", async () => {
	expect(
		stageTimeLine({ at: 1, name: "original replays", done: 24, of: 24 }),
	).toBe("original replays · done");
	expect(
		stageTimeLine({
			at: 2,
			name: "v1 replays",
			done: 1,
			of: 24,
			left: { words: "estimating…", how: "told once 2 replays are in" },
		}),
	).toBe("v1 replays · 1 of 24 · estimating…: told once 2 replays are in");
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	// answers read in before their times were recorded
	const database = new Database(
		join(shop.records.project.recordsFolder, "records.sqlite"),
	);
	database.run("UPDATE judgements SET at = NULL");
	database.close();
	const judging = timesOf(shop, "v1").find(({ at }) => at === 3);
	expect(judging?.startedAt).toBeDefined();
	expect(judging?.endedAt).toBeUndefined();
	expect(showOf(shop)).toContain(
		`  judging · done · from ${clockOf(judging?.startedAt as string)}`,
	);
}, 60_000);

test("a version's start: from its line's, never a later one's, to the first replay it sent; none where nothing was sent or the line isn't known", () => {
	const at = (ms: number) => ({ startedAt: ms, doneAt: [] });
	const said = (startedAt: number, endedAt: number) => ({
		startedAt: new Date(startedAt).toISOString(),
		endedAt: new Date(endedAt).toISOString(),
	});
	expect(startTimesOf(at(500), at(400), [100, 300, 900])).toEqual(
		said(300, 400),
	);
	// the original's replays are an earlier line's
	expect(startTimesOf(at(500), at(200), [100, 300, 900])).toEqual(
		said(300, 500),
	);
	expect(startTimesOf(at(500), undefined, [600])).toBeUndefined();
	expect(startTimesOf({ doneAt: [] }, at(400), [100])).toBeUndefined();
});
