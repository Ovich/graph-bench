// `gbench --stop` on an instance that holds its port and never answers: ended by its recorded pid after the check that
// the pid is still this folder's bench; any other program is left alone (dev-mode fix).
import { afterAll, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { processIsAlive } from "../lib/process-alive";
import { commandLineOf, endProcessTree } from "../lib/process-tree";
import { endUnansweringInstance, isBenchProcess } from "./busy-instance";

const SERVE = "__serve-instance";
const FOLDER = "C:/projects/fake-bench-folder";
const started: number[] = [];
afterAll(() => {
	for (const pid of started) if (processIsAlive(pid)) process.kill(pid);
});

/** A real process whose command line runs the serve verb on the folder, listening and never answering. */
function fakeSilentInstance(args: string[]): number {
	const child = spawn(
		process.execPath,
		[
			"-e",
			"Bun.listen({hostname:'127.0.0.1',port:0,socket:{data(){}}}); setInterval(()=>{},1e6)",
			...args,
		],
		{
			stdio: "ignore",
			windowsHide: true,
			detached: process.platform !== "win32",
		},
	);
	if (child.pid === undefined) throw new Error("fake instance did not start");
	started.push(child.pid);
	return child.pid;
}

async function untilCommandLine(pid: number): Promise<void> {
	for (let i = 0; i < 100 && commandLineOf(pid) === null; i++)
		await Bun.sleep(50);
}

test("a silent bench of this folder is ended by its pid", async () => {
	const pid = fakeSilentInstance([SERVE, FOLDER]);
	await untilCommandLine(pid);
	const outcome = await endUnansweringInstance(pid, FOLDER, SERVE, {
		commandLineOf,
		endProcessTree,
	});
	expect(outcome).toEqual({ kind: "ended", pid });
	expect(processIsAlive(pid)).toBe(false);
}, 30_000);

test("a pid now running another program is never ended", async () => {
	const pid = fakeSilentInstance(["something-else"]);
	await untilCommandLine(pid);
	const outcome = await endUnansweringInstance(pid, FOLDER, SERVE, {
		commandLineOf,
		endProcessTree,
	});
	expect(outcome.kind).toBe("not-ended");
	expect(processIsAlive(pid)).toBe(true);
}, 30_000);

test("an unreadable command line or a process that survives says so", async () => {
	expect(
		await endUnansweringInstance(1, FOLDER, SERVE, {
			commandLineOf: () => null,
			endProcessTree: async () => true,
		}),
	).toEqual({
		kind: "not-ended",
		pid: 1,
		reason: "its command line cannot be read",
	});
	expect(
		await endUnansweringInstance(1, FOLDER, SERVE, {
			commandLineOf: () => `bench ${SERVE} ${FOLDER}`,
			endProcessTree: async () => false,
		}),
	).toEqual({
		kind: "not-ended",
		pid: 1,
		reason: "it still runs after being ended",
	});
});

test("UP-5: a pid is the bench's by its command line; hidden, only when its process had started by the time it was recorded", () => {
	const since = Date.parse("2026-12-24T14:00:00Z");
	const isBench = (command: string, startedMs: number) =>
		isBenchProcess(
			{ pid: 7, startedMs, command },
			{ folder: FOLDER, since },
			SERVE,
		);
	expect(isBench(`bench ${SERVE} ${FOLDER}`, since)).toBe(true);
	expect(isBench(`bench ${SERVE} C:/projects/another`, since)).toBe(false);
	expect(isBench("another program", since)).toBe(false);
	// hidden: started just before it was recorded, even by a slow spawn; or since, as another program's
	expect(isBench("", since - 1_000)).toBe(true);
	expect(isBench("", since - 20_000)).toBe(true);
	expect(isBench("", since + 3_000)).toBe(false);
	// recorded with no start, or not listed at all
	expect(
		isBenchProcess(
			{ pid: 7, startedMs: since, command: "" },
			{ folder: FOLDER, since: Number.NaN },
			SERVE,
		),
	).toBe(false);
	expect(isBenchProcess(undefined, { folder: FOLDER, since }, SERVE)).toBe(
		false,
	);
});
