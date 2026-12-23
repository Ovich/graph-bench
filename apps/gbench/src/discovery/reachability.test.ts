// D12: a stopped server reads reloading, then can't reach at 5 s, and up again by itself.
import { expect, test } from "bun:test";
import { nextReachability, type Reachability } from "./reachability";

test("silent under 5 s since the last answer is reloading, 5 s or more is can't reach, an answer is up", () => {
	// a server already past its first misses (hysteresis is tested below)
	let state: Reachability = { kind: "up", answeredAt: 10_000, misses: 2 };
	const seen: string[] = [];
	for (const [outcome, at] of [
		["silent", 10_000],
		["silent", 14_999],
		["silent", 15_000],
		["silent", 30_000],
		["answered", 31_000],
	] as const) {
		state = nextReachability(state, outcome, at);
		seen.push(state.kind);
	}
	expect(seen).toEqual([
		"reloading",
		"reloading",
		"cant-reach",
		"cant-reach",
		"up",
	]);
});

test("an up server that misses one or two checks stays up (a slow /ok is no flap); three in a row leave up", () => {
	let state: Reachability = { kind: "up", answeredAt: 1_000 };
	for (const [outcome, at] of [
		["silent", 2_000],
		["answered", 3_000],
		["silent", 4_000],
		["silent", 5_000],
		["answered", 6_000],
		["unhealthy", 7_000],
		["answered", 8_000],
	] as const) {
		state = nextReachability(state, outcome, at);
		expect(state.kind).toBe("up");
	}
	for (const at of [9_000, 10_000]) {
		state = nextReachability(state, "silent", at);
		expect(state.kind).toBe("up");
	}
	state = nextReachability(state, "silent", 11_000);
	expect(state.kind).toBe("reloading");
	expect(nextReachability(state, "answered", 12_000).kind).toBe("up");
});

test("repeated restarts change state three times each and settle", () => {
	let state: Reachability = { kind: "up", answeredAt: 0 };
	const changes: string[] = [];
	let at = 0;
	for (let restart = 0; restart < 3; restart++) {
		for (let tick = 0; tick < 12; tick++) {
			at += 1_000;
			const next = nextReachability(state, "silent", at);
			if (next.kind !== state.kind) changes.push(next.kind);
			state = next;
		}
		at += 1_000;
		const back = nextReachability(state, "answered", at);
		if (back.kind !== state.kind) changes.push(back.kind);
		state = back;
	}
	expect(changes).toEqual(
		Array(3).fill(["reloading", "cant-reach", "up"]).flat(),
	);
});

test("V9-2: a server that answers, but not as an Agent Server, reads so at once, never reloading or can't reach", () => {
	// one a bench saw answer, past its misses, and one first seen this way
	for (const previous of [
		{ kind: "up", answeredAt: 1_000, misses: 2 },
		{ kind: "cant-reach", lastAnswerAt: 0 },
	] satisfies Reachability[]) {
		const next = nextReachability(previous, "not-agent-server", 2_000);
		expect(next.kind).toBe("not-agent-server");
		expect(nextReachability(next, "answered", 3_000).kind).toBe("up");
	}
	// a single such answer from an up server is no flap
	expect(
		nextReachability(
			{ kind: "up", answeredAt: 1_000 },
			"not-agent-server",
			2_000,
		).kind,
	).toBe("up");
});
