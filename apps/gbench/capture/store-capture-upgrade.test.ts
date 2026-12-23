// Store capture after an upgrade that brought hook.json, with recording already on (T22, store-capture §5): the bench
// gives every checkout that records its hook.json, the instance's own or another it serves; a hook that finds none says so.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Calls } from "../src/calls";
import { RECORDING_FLAG_FILE, Recording } from "../src/recording";
import { Records } from "../src/records";
import { Runs } from "../src/runs";
import { runIntakeApp, type StandIn, startStandIn } from "./capture-harness.ts";

const PER_RUN_TIMEOUT_MS = 120_000;
const clock = () => new Date();
let standIn: StandIn;
beforeAll(async () => {
	standIn = await startStandIn();
});
afterAll(() => standIn.stop());

test(
	"recording on in the main checkout since before hook.json, the instance in a worktree: its tick writes main's hook.json, a hooked run there gives invoke and store lines and a pool entry",
	async () => {
		const home = mkdtempSync(join(tmpdir(), "gbench-upgrade-"));
		const main = join(home, "main");
		const worktree = join(main, ".claude", "worktrees", "w");
		mkdirSync(worktree, { recursive: true });
		writeFileSync(
			join(main, "langgraph.json"),
			JSON.stringify({
				graphs: {
					intake_js: "./src/intake.ts:graph",
					profile_reading_js: "./src/reading.ts:graph",
				},
			}),
		);
		// the instance's records are the worktree's; main records since before the upgrade: its flag, no hook.json
		const records = Records.open(worktree, { home, clock });
		const mainRecords = Records.at(records, main);
		mainRecords.recordings.start();
		const { captureFolder } = mainRecords.project;
		mkdirSync(captureFolder, { recursive: true });
		writeFileSync(join(captureFolder, RECORDING_FLAG_FILE), "on\n");
		expect(existsSync(join(captureFolder, "hook.json"))).toBe(false);

		// the instance's own intake tick
		Recording.keepHookSettings(records);
		expect(existsSync(join(captureFolder, "hook.json"))).toBe(true);

		const run = await runIntakeApp(standIn.url, [], {
			captureDir: captureFolder,
		});
		expect(run.exitCode).toBe(0);
		const types = new Set(run.lines.map((line) => line.type));
		expect([types.has("invoke"), types.has("store")]).toEqual([true, true]);
		Calls.captured.readNow(mainRecords, {
			folder: captureFolder,
			clock,
			isGone: () => false,
			keptCall: (call) => Runs.keepAppRun(mainRecords, main, call, false),
			rootsClosed: (closings: Parameters<typeof Runs.closeEntryRuns>[1]) =>
				Runs.closeEntryRuns(mainRecords, closings),
			keptEntry: (line) => Runs.keepEntry(mainRecords, main, line),
		});
		expect(mainRecords.poolOf("intake_js").length).toBeGreaterThan(0);
	},
	PER_RUN_TIMEOUT_MS,
);

test(
	"no hook.json while recording: the hook keeps no entry and says it is idle, once, and why",
	async () => {
		const run = await runIntakeApp(standIn.url, [], { hookSettings: null });
		expect(run.exitCode).toBe(0);
		expect(run.lines.filter((line) => line.type === "invoke")).toEqual([]);
		const idle = run.lines.filter(
			(line) => line.type === "status" && line.phase === "store_idle",
		);
		expect(idle).toHaveLength(1);
		expect(String(idle[0]?.reason)).toStartWith("no hook.json in ");
	},
	PER_RUN_TIMEOUT_MS,
);
