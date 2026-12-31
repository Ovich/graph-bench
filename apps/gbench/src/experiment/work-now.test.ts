// What runs in an experiment's place, as the records keep it for the page's thread (page-apart#D4): at each moment of a line's
// life what `Work` answers a view, and never ahead of the record it speaks of.
import { expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { replayIdOf, type UnderwayNow } from "../records";
import { ReplayEnded } from "../replay";
import { shopWith } from "./shop.fixture";
import { Work } from "./work";

// git runs several times a version
setDefaultTimeout(30_000);

type Shop = ReturnType<typeof shopWith>;

/** What `Work` answers a view, in the row's own shape. */
function asWorkSays({ records }: Shop) {
	const began = Work.began(records);
	return {
		isLine: Work.isUnderway(records),
		typed: Work.isUnderway(records) ? began?.line : undefined,
		doing: Work.doing(records),
		step: Work.step(records),
		nextTry: Work.nextTry(records),
		out: Work.outNow(records).map(({ n, at, ...each }) => ({
			id: replayIdOf(n, each),
			at,
		})),
		next: Work.next(records),
		before: Work.before(records),
		began,
	};
}

function asKept({ records }: Shop) {
	const { line, ...kept } = records.now.line("") as UnderwayNow;
	return {
		isLine: line !== undefined,
		typed: line?.typed,
		doing: kept.doing,
		step: kept.step,
		nextTry: kept.nextTry,
		out: kept.out,
		next: kept.next,
		before: kept.before,
		began: kept.began,
	};
}

/** Each state kept, in order; at each, what `Work` says then, and every replay gone from it in the records. */
function watched(shop: Shop) {
	const kept: UnderwayNow[] = [];
	const { now, samples } = shop.records;
	const keepLine = now.keepLine;
	spyOn(now, "keepLine").mockImplementation((place, state) => {
		keepLine(place, state);
		expect(asKept(shop)).toEqual(asWorkSays(shop));
		const still = new Set(state?.out.map(({ id }) => id));
		for (const { id } of kept.at(-1)?.out ?? [])
			if (!still.has(id)) expect(samples.get(id)?.id).toBe(id);
		if (state) kept.push(structuredClone(state));
	});
	return kept;
}

test("a line's whole life: typed, its version known, replaying, judging, ended; another typed in its stead", async () => {
	const shop = shopWith();
	await shop.start();
	const kept = watched(shop);
	const folder = shop.worktree("a", "Monday it comes, thank you");
	let whileReplaying = 0;
	shop.ways.onReplay = () => {
		whileReplaying++;
		expect(asKept(shop)).toEqual(asWorkSays(shop));
	};
	expect((await shop.judged(shop.tryIt(folder))).exit).toBe(0);
	expect(whileReplaying).toBeGreaterThan(0);
	const [typed] = kept;
	expect(typed?.line?.typed).toStartWith("gbench try ");
	expect(typed?.line?.version).toBeUndefined();
	expect(typed?.step?.what).toBe("getting ready");
	expect(kept.some(({ line }) => line?.version === "v1")).toBe(true);
	expect(kept.some(({ out }) => out.length > 0)).toBe(true);
	expect([...new Set(kept.map(({ step }) => step?.what))]).toEqual([
		"getting ready",
		"replaying",
		"judging",
		undefined,
	]);
	await Bun.sleep(0);
	expect(asKept(shop)).toMatchObject({ isLine: false, doing: "", out: [] });
	expect(asKept(shop)).toEqual(asWorkSays(shop));

	const left = shop.tryIt(shop.worktree("b", "late"));
	const other = shop.tryIt(shop.worktree("c", "later still"));
	await left;
	expect(asKept(shop)).toEqual(asWorkSays(shop));
	Work.stop(shop.records);
	await other;
	expect(asKept(shop)).toMatchObject({ isLine: false, doing: "" });
	expect(asKept(shop)).toEqual(asWorkSays(shop));
});

test("waiting on a rate limit: its next try is kept, and gone once the replays go on", async () => {
	const shop = shopWith();
	await shop.start();
	shop.ways.rateLimitWaits = { waitsMs: [20], mostMs: 5_000 };
	const given = shop.ways.sender;
	let limited = 0;
	shop.ways.sender = (records, reach) => {
		const sender = given?.(records, reach);
		if (!sender) throw new Error("the shop has its sender");
		return {
			...sender,
			replay: async (...args) => {
				if (limited++ < 1)
					throw new ReplayEnded({ kind: "limited" }, "429: too many");
				return sender.replay(...args);
			},
		};
	};
	const { now } = shop.records;
	const waits: UnderwayNow[] = [];
	const keepLine = now.keepLine;
	spyOn(now, "keepLine").mockImplementation((place, state) => {
		keepLine(place, state);
		expect(asKept(shop)).toEqual(asWorkSays(shop));
		if (state?.nextTry !== undefined) waits.push(structuredClone(state));
	});
	const folder = shop.worktree("a", "Monday it comes, thank you");
	expect((await shop.judged(shop.tryIt(folder))).exit).toBe(0);
	expect(waits.length).toBeGreaterThan(0);
	expect(waits.map(({ step }) => step?.what)).toContain(
		"waiting on the rate limit",
	);
	await Bun.sleep(0);
	expect(shop.records.now.line("")?.nextTry).toBeUndefined();
});
