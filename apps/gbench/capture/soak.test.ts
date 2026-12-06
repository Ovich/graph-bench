// The soak (capture-hook#D11, D26): 1,000 sequential and 200 parallel calls through each hook against the examples'
// stand-in, each call under a 10 s watchdog in the client; a stall fails the test naming the call. The one heavy test.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	assembleCalls,
	capturedLines,
	type Hook,
	runClient,
	type StandIn,
	startStandIn,
} from "./capture-harness.ts";

const SEQUENTIAL_CALLS = 1000;
const PARALLEL_CALLS = 200;
const SOAK_TIMEOUT_MS = 300_000;
let standIn: StandIn;
beforeAll(async () => {
	standIn = await startStandIn();
});
afterAll(() => standIn.stop());

describe.each<Hook>(["node", "python"])("the %s hook under load", (hook) => {
	test.each([
		["sequential", SEQUENTIAL_CALLS],
		["parallel", PARALLEL_CALLS],
	])(
		"%s: %d calls, none stalled, each recorded whole",
		async (mode, count) => {
			const run = await runClient(hook, standIn.url, mode, count);
			expect(run.output.error).toBeUndefined();
			expect(run.output.failedCall).toBeUndefined();
			expect(run.exitCode).toBe(0);
			expect(run.output.lengths).toHaveLength(count);
			const calls = assembleCalls(capturedLines(run.captureDir));
			expect(calls).toHaveLength(count);
			expect(
				calls.filter(
					(call) =>
						!call.done || call.done.error || call.response?.status !== 200,
				),
			).toEqual([]);
		},
		SOAK_TIMEOUT_MS,
	);
});
