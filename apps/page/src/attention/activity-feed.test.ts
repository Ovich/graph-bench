// W-1, W-4: a page held open while the bench writes reads Activity's history once, then only the rows after its last
// one, however slow the server and however often the live feed moves; a slow catch-up is never restarted from 0.
import { expect, test } from "bun:test";
import type { ActivityRow } from "@graph-bench/contracts";
import { ACTIVITY_PAGE_MAX, ActivityFeed } from "./activity-feed";

const rowAt = (seq: number): ActivityRow => ({
	seq,
	at: "2026-12-22T00:00:00Z",
	kind: "event",
	act: false,
	text: `row ${seq}`,
});
const settle = (ms: number) => new Promise((done) => setTimeout(done, ms));

test("a page held while the feed moves faster than a read answers reads each row once, the history only once", async () => {
	const history = Array.from({ length: 4500 }, (_, index) => rowAt(index + 1));
	const askedSince: number[] = [];
	const readPage = async (since: number) => {
		askedSince.push(since);
		await settle(20); // the server answers slower than the feed moves (the client's 30-40 s against 250 ms)
		return history.filter((row) => row.seq > since).slice(0, ACTIVITY_PAGE_MAX);
	};
	const received: ActivityRow[] = [];
	let caughtUpTimes = 0;
	const feed = ActivityFeed.open({
		readPage,
		spacingMs: 10,
		onRows: (fresh) => received.push(...fresh),
		onCaughtUp: () => caughtUpTimes++,
	});
	// the live feed moves every 2 ms for 480 moves (two minutes at 250 ms), the bench writing a row every 4th
	for (let move = 0; move < 480; move++) {
		if (move % 4 === 0) history.push(rowAt(history.length + 1));
		feed.wake();
		await settle(2);
	}
	await settle(200);
	feed.close();

	expect(received.map((row) => row.seq)).toEqual(history.map((row) => row.seq));
	expect(askedSince.filter((since) => since === 0)).toHaveLength(1);
	expect(caughtUpTimes).toBe(1);
	// bounded: the catch-up's pages, then at most one read per spacing and answer
	expect(askedSince.length).toBeLessThan(80);
});

test("a fast server is read at most once per spacing, however often the feed moves", async () => {
	let reads = 0;
	const feed = ActivityFeed.open({
		readPage: async () => {
			reads++;
			return [];
		},
		spacingMs: 50,
		onRows: () => undefined,
		onCaughtUp: () => undefined,
	});
	const started = Date.now();
	for (let move = 0; move < 200; move++) {
		feed.wake();
		await settle(2);
	}
	const elapsed = Date.now() - started;
	feed.close();
	expect(reads).toBeLessThanOrEqual(Math.ceil(elapsed / 50) + 1);
	expect(reads).toBeGreaterThan(1);
});

test("a closed feed reads nothing more and hands back no rows", async () => {
	let reads = 0;
	const received: ActivityRow[] = [];
	const feed = ActivityFeed.open({
		readPage: async () => {
			reads++;
			await settle(5);
			return [rowAt(reads)];
		},
		spacingMs: 0,
		onRows: (fresh) => received.push(...fresh),
		onCaughtUp: () => undefined,
	});
	feed.wake();
	feed.close();
	feed.wake();
	await settle(30);
	expect(reads).toBe(1);
	expect(received).toEqual([]);
});
