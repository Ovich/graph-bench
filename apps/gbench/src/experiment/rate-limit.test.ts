// T45: a model's API that takes only so many requests at once. Replays met by its rate limit wait and go back in the queue,
// fewer at once, never counted as failed; past their most waiting the experiment pauses, and the judging agent stays.
import { expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ReplayEnded } from "../replay";
import { judgeVerbOf } from "./judge-verb";
import { RateLimitRoom } from "./rate-limit-room";
import { shopWith } from "./shop.fixture";
import { Work } from "./work";

setDefaultTimeout(20_000);

/** A stand-in model's API: past `most` requests at once, each answers 429. */
function limitedTo(shop: ReturnType<typeof shopWith>, most: number) {
	const seen = { most: 0, limited: 0, doing: new Set<string>() };
	let inFlight = 0;
	const given = shop.ways.sender;
	shop.ways.rateLimitWaits = { waitsMs: [5, 10, 20], mostMs: 2_000 };
	shop.ways.sender = (records, reach) => {
		const sender = given?.(records, reach);
		if (!sender) throw new Error("the shop has its sender");
		return {
			...sender,
			replay: async (...args) => {
				inFlight++;
				seen.doing.add(Work.doing(shop.records));
				try {
					await Bun.sleep(5);
					if (inFlight > most) {
						seen.limited++;
						throw new ReplayEnded(
							{ kind: "limited" },
							"RateLimitError: 429 Number of concurrent requests across all models has exceeded your limit",
						);
					}
					seen.most = Math.max(seen.most, inFlight);
					return await sender.replay(...args);
				} finally {
					inFlight--;
				}
			},
		};
	};
	return seen;
}

test("an API that takes 2 at once: every replay in, fewer sent at once, none failed", async () => {
	const shop = shopWith();
	const seen = limitedTo(shop, 2);
	const started = await shop.judged(shop.start());
	expect(started.exit).toBe(0);
	expect(started.text).toContain("$0.18 for 18 replays");
	expect(started.text).not.toContain("failed");
	expect(seen.limited).toBeGreaterThan(0);
	expect(seen.most).toBeLessThanOrEqual(2);
	// T148: the line under way names the at-once number once a limit changed it
	expect([...seen.doing].some((doing) => / 2 at once$/.test(doing))).toBe(true);
	expect(shop.sent).toHaveLength(18);
});

test('gbench.json\'s replay."at once" is the most sent at once, said by the dry run', async () => {
	const shop = shopWith();
	writeFileSync(
		join(shop.folder, "gbench.json"),
		JSON.stringify({
			replay: { "at once": 1, shop: { requires: ["configurable.shop"] } },
		}),
	);
	const seen = limitedTo(shop, 1);
	expect((await shop.start({ "dry-run": true })).text).toContain(
		"× 3 replays = 18 a version, the 6 conversations held back apart, replays 1 at a time, up to 1 (adaptive)",
	);
	expect((await shop.judged(shop.start())).exit).toBe(0);
	expect(seen).toMatchObject({ most: 1, limited: 0 });
});

test("limited past its most waiting: the experiment pauses, nothing failed, the same line goes on; the judging agent stays", async () => {
	const shop = shopWith();
	limitedTo(shop, 0);
	shop.ways.rateLimitWaits = { waitsMs: [5, 10, 20], mostMs: 60 };
	const paused = await shop.start();
	expect(paused.exit).toBe(3);
	expect(paused.text).toStartWith("rate limited: exp:1/");
	expect(paused.text).toContain("the experiment pauses, nothing failed");
	expect(paused.next).toEqual([expect.stringMatching(/^gbench start /)]);
	const judge = await judgeVerbOf({ answerMs: 2_000, startMs: 100 })(
		shop.context,
	);
	expect(judge.exit).toBe(3);
	expect(judge.text).toStartWith(
		"waiting for the line's next files: rate limited",
	);
	// V1-58: the experiment's line first, then the judge's again
	expect(judge.next).toEqual([
		expect.stringMatching(/^gbench start /),
		"gbench judge",
	]);
	// the bench started anew: the records say the original's replays are still to come
	Work.forget(shop.records);
	const afterRestart = await judgeVerbOf({ answerMs: 2_000, startMs: 50 })(
		shop.context,
	);
	expect(afterRestart).toMatchObject({
		exit: 3,
		text: "waiting for the line's next files: no line is running; run gbench judge again once the experiment's line runs",
	});
});

test("T50: a replay waiting out a limit gives the next try's time, gone once it is sent again", async () => {
	const room = new RateLimitRoom(2);
	expect(room.nextTry()).toBeUndefined();
	const before = Date.now();
	const waited = room.waitThen(30, () => {});
	expect(room.nextTry()).toBeGreaterThanOrEqual(before + 30);
	await waited;
	expect(room.nextTry()).toBeUndefined();
});

test('T148: no replay."at once": the dry run says 4 at a time, up to 8, its estimate on the 4', async () => {
	const shop = shopWith();
	const dry = (await shop.start({ "dry-run": true })).text;
	expect(dry).toContain(
		"held back apart, replays 4 at a time, up to 8 (adaptive)",
	);
	expect(dry.match(/at a time/g)).toHaveLength(1);
});

test("T148: replays start at 4 and rise past it while the API answers every one", async () => {
	const shop = shopWith();
	const seen = limitedTo(shop, 99);
	expect((await shop.judged(shop.start())).exit).toBe(0);
	expect(seen.limited).toBe(0);
	expect(seen.most).toBeGreaterThan(4);
	expect(seen.most).toBeLessThanOrEqual(8);
});

test("T148: the room starts at 4 under a cap of 8, halves once a wave to 1, rises by one per 10 clean up to the cap", () => {
	const room = new RateLimitRoom(8);
	expect(room.atOnce).toBe(4);
	room.limited(1, 0);
	room.limited(1, 0);
	expect(room.atOnce).toBe(2);
	room.sent();
	room.limited(1, 0);
	room.sent();
	room.limited(1, 0);
	expect(room.atOnce).toBe(1);
	for (let i = 0; i < 100; i++) {
		room.sent();
		room.back({ isClean: true });
	}
	expect(room.atOnce).toBe(8);
	expect(new RateLimitRoom(2).atOnce).toBe(2);
});
