// D12: a stopped server reads reloading, then can't reach at 5 s, and up again by itself.
import { expect, test } from "bun:test";
import { nextReachability, type Reachability } from "./reachability";

test("silent under 5 s since the last answer is reloading, 5 s or more is can't reach, an answer is up", () => {
	let state: Reachability = { kind: "up", answeredAt: 10_000 };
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
