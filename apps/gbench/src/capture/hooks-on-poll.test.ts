// P-1: a page's poll never reads the process table while nothing changed: the probe (a PowerShell process table and
// netstat on Windows, ~0.9 s each time) held the instance's loop for seconds under a few pollers.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ProcessProbe } from "./capture-writers";
import { hooksOfServersOnPoll } from "./hooks-on-poll";
import { captureHookPaths } from "./reading/hook-build";

const saved = process.env.GBENCH_HOME;
beforeAll(() => {
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-poll-hooks-"));
	// this test's process carries this build's hook load mark, as a hooked server's does
	const loaded = join(dirname(dirname(captureHookPaths().nodeHook)), "loaded");
	mkdirSync(loaded, { recursive: true });
	writeFileSync(join(loaded, String(process.pid)), "");
});
afterAll(() => {
	if (saved === undefined) delete process.env.GBENCH_HOME;
	else process.env.GBENCH_HOME = saved;
});

/** A probe saying this process listens on every port, counting how often it is read. */
function countedProbe(): { probe: ProcessProbe; reads: () => number } {
	let reads = 0;
	return {
		probe: {
			listeningPid: () => {
				reads++;
				return process.pid;
			},
			parents: () => new Map(),
			commandLines: () => new Map(),
		},
		reads: () => reads,
	};
}

test("P-1: the poll reads the process probe once while the hook loads and the servers stay the same", () => {
	const { probe, reads } = countedProbe();
	const servers = ["http://127.0.0.1:41001"];
	for (const now of [0, 500, 1_500]) {
		const hooked = hooksOfServersOnPoll(servers, { probe, clock: () => now });
		expect(hooked.has("http://127.0.0.1:41001")).toBe(true);
	}
	expect(reads()).toBe(1);
});

test("P-1: past two seconds the poll answers with the last reading at once and reads again in the background", async () => {
	const first = countedProbe();
	const servers = ["http://127.0.0.1:41002"];
	let now = 0;
	const clock = () => now;
	hooksOfServersOnPoll(servers, { probe: first.probe, clock });
	// the server's listener gone: the reading in the background says it, the poll meanwhile the last one
	let rereads = 0;
	const probeSoon = async (): Promise<ProcessProbe> => {
		rereads++;
		return { ...first.probe, listeningPid: () => null };
	};
	now = 2_500;
	const meanwhile = hooksOfServersOnPoll(servers, { probeSoon, clock });
	expect(meanwhile.has("http://127.0.0.1:41002")).toBe(true);
	hooksOfServersOnPoll(servers, { probeSoon, clock });
	expect(rereads).toBe(1);
	await Bun.sleep(0);
	expect(
		hooksOfServersOnPoll(servers, { probeSoon, clock }).has(
			"http://127.0.0.1:41002",
		),
	).toBe(false);
	expect(first.reads()).toBe(1);
});

test("P-1: other servers are read at once, never answered from another set's reading", () => {
	// this process listens on 41004 only
	let reads = 0;
	const probe: ProcessProbe = {
		listeningPid: (port) => {
			reads++;
			return port === 41004 ? process.pid : null;
		},
		parents: () => new Map(),
		commandLines: () => new Map(),
	};
	const clock = () => 0;
	expect(
		hooksOfServersOnPoll(["http://127.0.0.1:41003"], { probe, clock }).size,
	).toBe(0);
	const hooked = hooksOfServersOnPoll(
		["http://127.0.0.1:41003", "http://127.0.0.1:41004"],
		{ probe, clock },
	);
	expect([...hooked.keys()]).toEqual(["http://127.0.0.1:41004"]);
	expect(reads).toBe(3);
});
