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
	const seen = { most: 0, limited: 0 };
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
		"× 3 replays = 18 a version, the 6 conversations held back apart, at most 1 at once",
	);
	expect((await shop.judged(shop.start())).exit).toBe(0);
	expect(seen).toEqual({ most: 1, limited: 0 });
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
	expect(judge.text).toStartWith("nothing to judge yet: rate limited");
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
		text: "nothing to judge yet: no line is running; run gbench judge again once the experiment's line runs",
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
