// What runs is the switch: an app's hook writes whether the bench runs or not; the bench's next start reads it.
import { expect, test } from "bun:test";
import { existsSync, utimesSync, writeFileSync } from "node:fs";
import { Calls } from "../calls";
import {
	callLines,
	folderWith,
	NOW,
	tagsOf,
} from "../calls/capture-fixture-files";
import { Runs } from ".";

test("an app run 10 days before the bench came back is read with its own times, its calls kept, then its file deleted; a file it could not read stays", () => {
	const { records, intake, file, folder } = folderWith();
	const at = NOW - 10 * 86_400_000;
	const day = new Date(at);
	const line = (pid: number, more: object) =>
		JSON.stringify({ t: at, pid, root_run_id: `e${pid}`, ...more });
	const invoked = (pid: number) => [
		line(pid, {
			type: "invoke",
			entry: `e${pid}`,
			graph: "intake",
			input: { userId: "u1" },
			configurable: {},
			endSaid: true,
		}),
		...callLines(pid, 1, at + 10, {
			...tagsOf("think"),
			run_id: `e${pid}`,
			root_run_id: `e${pid}`,
		}),
	];
	// one that ended, one whose app died in it
	writeFileSync(
		file(41),
		`${[
			...invoked(41),
			line(41, { type: "root_ended", entry: "e41", t: at + 60_000 }),
		].join("\n")}\n`,
	);
	writeFileSync(file(42), `${invoked(42).join("\n")}\n`);
	for (const pid of [41, 42]) utimesSync(file(pid), day, day);
	const start = (beforeRead = () => {}) =>
		Calls.captured
			.startIntake(records, {
				...intake,
				beforeRead,
				isGone: () => true,
				keptCall: (call) => Runs.keepAppRun(records, folder, call, true),
				keptEntry: (line) => Runs.keepEntry(records, folder, line),
				rootsClosed: (closings) => Runs.closeEntryRuns(records, closings),
			})
			.stop();
	const filesLeft = () => [41, 42].map((pid) => existsSync(file(pid)));

	start(() => {
		throw new Error("the disk is full");
	});
	expect(filesLeft()).toEqual([true, true]);
	start();

	expect(records.runs.ofRunId("e41")).toMatchObject({
		status: "success",
		startedAt: new Date(at).toISOString(),
		endedAt: new Date(at + 60_000).toISOString(),
	});
	expect(records.runs.ofRunId("e42")).toMatchObject({
		status: "cut",
		startedAt: new Date(at).toISOString(),
	});
	expect(records.captured.ofRun("e41")).toHaveLength(1);
	expect(filesLeft()).toEqual([false, false]);
});
