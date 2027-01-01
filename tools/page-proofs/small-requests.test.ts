import { expect, test } from "bun:test";
import { waitsBetween, waitsWatched } from "./small-requests";

test("time waited is counted once, however many requests waited through it", () => {
	const waits = [
		{ at: 0, ms: 10 },
		{ at: 100, ms: 300 },
		{ at: 150, ms: 250 },
		{ at: 500, ms: 60 },
	];
	const { share, longest } = waitsBetween(waits, 0, 1_000);
	expect(share).toBeCloseTo(0.3);
	expect(longest).toBe(300);
});

test("a wait past the end counts until it, one sent outside not at all", () => {
	const waits = [
		{ at: -50, ms: 500 },
		{ at: 900, ms: 400 },
		{ at: 1_000, ms: 900 },
	];
	expect(waitsBetween(waits, 0, 1_000)).toEqual({
		share: 0.1,
		ninetyFifth: 400,
		longest: 400,
	});
});

test("95 of 100 waited no longer than the 95th", () => {
	const waits = Array.from({ length: 100 }, (_, at) => ({ at, ms: at + 1 }));
	const { ninetyFifth } = waitsBetween(waits, 0, 100);
	expect(ninetyFifth).toBeGreaterThanOrEqual(95);
	expect(ninetyFifth).toBeLessThanOrEqual(96);
});

test("one refused waited until the next answer, and nothing is thrown", async () => {
	const answering = () =>
		new Response("its answer is kept no more", { status: 404 });
	const before = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: answering,
	});
	const { port } = before;
	await before.stop(true);
	const waiting = waitsWatched(`http://127.0.0.1:${port}`);
	await Bun.sleep(400);
	const again = Bun.serve({ hostname: "127.0.0.1", port, fetch: answering });
	try {
		const { longest, share } = waitsBetween(
			await waiting.soFar(),
			0,
			performance.now(),
		);
		expect(longest).toBeGreaterThanOrEqual(300);
		expect(share).toBeGreaterThan(0);
	} finally {
		waiting.stop();
		await again.stop(true);
	}
});

test("a server that has no such route is not measured as one that never waits", async () => {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Response("not found", { status: 404 }),
	});
	const waiting = waitsWatched(`http://127.0.0.1:${server.port}`);
	await Bun.sleep(150);
	waiting.stop();
	await expect(waiting.soFar()).rejects.toThrow("not answered by their route");
	await server.stop(true);
});
