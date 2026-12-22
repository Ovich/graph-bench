import { expect, test } from "bun:test";
import type { InstanceState } from "@graph-bench/contracts";
import {
	type BenchConnection,
	connectionAfter,
	initialConnection,
	pollInstanceState,
	waitAfterMissed,
} from "./bench-connection";

const state: InstanceState = {
	project: { folder: "/work/demo", name: "demo" },
	langgraphConfig: null,
	servers: [],
	notAttached: [],
	instance: { port: 4100, startedAt: "2026-12-03T00:00:00Z", version: "0.0.0" },
	runs: [],
	activity: [],
	recording: { on: false },
};

test("a bench that stops answering keeps what the page showed, and says it is disconnected", () => {
	const shown = connectionAfter(initialConnection, { kind: "answered", state });
	const once = connectionAfter(shown, { kind: "unreachable" });
	expect(once.disconnected).toBe(false);
	const twice = connectionAfter(once, { kind: "unreachable" });
	const stopped = connectionAfter(twice, { kind: "unreachable" });
	expect(stopped).toMatchObject({
		lastState: state,
		disconnected: true,
		missed: 3,
	});
	expect(
		connectionAfter(stopped, { kind: "answered", state }).disconnected,
	).toBe(false);
});

test("aborted polls between answers never toggle the page: a miss, an answer, a miss, an answer stay connected", () => {
	let connection = connectionAfter(initialConnection, {
		kind: "answered",
		state,
	});
	for (let i = 0; i < 10; i++) {
		connection = connectionAfter(connection, { kind: "unreachable" });
		expect(connection.disconnected).toBe(false);
		connection = connectionAfter(connection, { kind: "answered", state });
		expect(connection.disconnected).toBe(false);
	}
});

/** `r` a refusal, `t` a poll that ran out, `a` an answer; five seconds apart. */
const after = (polls: string): BenchConnection =>
	[...polls].reduce(
		(held, poll, at) =>
			connectionAfter(
				held,
				poll === "a"
					? { kind: "answered", state }
					: { kind: poll === "r" ? "unreachable" : "timedOut" },
				at * 5_000,
			),
		initialConnection,
	);

test("polls that run out are a busy bench: never disconnected, what was shown kept, the silence measured", () => {
	const busy = after(`a${"t".repeat(20)}`);
	expect(busy).toMatchObject({
		lastState: state,
		disconnected: false,
		missed: 0,
		silentMs: 100_000,
	});
	expect(after(`a${"t".repeat(20)}a`).silentMs).toBe(0);
	// a page opened on a busy bench counts from its first poll
	expect(after("ttt")).toMatchObject({ disconnected: false, silentMs: 10_000 });
});

test("refusals are counted across polls that ran out, and only they", () => {
	expect(after("artrt").disconnected).toBe(false);
	expect(after("artrtr").disconnected).toBe(true);
	// stopped, then slow to come back: still stopped until it answers
	expect(after("arrrt").disconnected).toBe(true);
	expect(after("arrrta").disconnected).toBe(false);
	expect(after("arrarr").disconnected).toBe(false);
});

test("V2-3: a poll waits for its answer, never aborted; a refusal is unreachable", async () => {
	const realFetch = globalThis.fetch;
	const asked: (RequestInit | undefined)[] = [];
	try {
		globalThis.fetch = ((_url: string, init?: RequestInit) => {
			asked.push(init);
			return Promise.reject(new TypeError("Failed to fetch"));
		}) as unknown as typeof fetch;
		expect(await pollInstanceState()).toEqual({ kind: "unreachable" });
		expect(asked[0]?.signal).toBeUndefined();
	} finally {
		globalThis.fetch = realFetch;
	}
});

test("T127 (V2-25): a bench that refuses is asked less and less often, its console kept quiet; an answer brings it back to 2 s", () => {
	expect([0, 1, 2, 3, 4, 9].map(waitAfterMissed)).toEqual([
		2_000, 4_000, 8_000, 16_000, 16_000, 16_000,
	]);
});
