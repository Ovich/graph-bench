// IS-1: an instance asked to stop ends its version servers first and exits within its bound, whatever its tidying does.
import { expect, test } from "bun:test";
import { exitWithinBound } from "./instance-exit";

test("the servers are ended first, then the tidying, then the exit", async () => {
	const steps: string[] = [];
	await exitWithinBound(
		{
			endServers: async () => void steps.push("servers ended"),
			tidy: async () => void steps.push("tidied"),
			exit: () => void steps.push("exited"),
		},
		1_000,
	);
	expect(steps).toEqual(["servers ended", "tidied", "exited"]);
});

test("a tidying that never ends (a restart loop mid-way) still exits at the bound", async () => {
	let exits = 0;
	const startedMs = performance.now();
	await exitWithinBound(
		{
			endServers: async () => {},
			tidy: () => new Promise(() => {}),
			exit: () => {
				exits++;
			},
		},
		200,
	);
	expect(exits).toBe(1);
	expect(performance.now() - startedMs).toBeLessThan(2_000);
});

test("a step that fails does not keep the instance up", async () => {
	const steps: string[] = [];
	await exitWithinBound(
		{
			endServers: async () => {
				throw new Error("taskkill refused");
			},
			tidy: async () => void steps.push("tidied"),
			exit: () => void steps.push("exited"),
		},
		1_000,
	);
	expect(steps).toEqual(["tidied", "exited"]);
});
