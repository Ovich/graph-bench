// A graph's server banner (see-graph#D12, T50): over a graph run whose server is down or gone; never over an app-captured
// run, whose calls come from the hook and not from a server.
import { expect, test } from "bun:test";
import { isServerBannered } from "./graph-screen";

test("a graph run's server down or gone is bannered; up, reloading or can't-reach is said in the menu alone (T50)", () => {
	expect(isServerBannered("unhealthy", false)).toBe(true);
	expect(isServerBannered("gone", false)).toBe(true);
	expect(isServerBannered("needs-credentials", false)).toBe(true);
	expect(isServerBannered("up", false)).toBe(false);
	expect(isServerBannered("reloading", false)).toBe(false);
	expect(isServerBannered("cant-reach", false)).toBe(false);
});

test("an app-captured run never gets a server banner, whatever its graph's server is said to be", () => {
	for (const state of [
		"unhealthy",
		"gone",
		"not-agent-server",
		"needs-credentials",
		"cant-reach",
	] as const)
		expect(isServerBannered(state, true)).toBe(false);
});
