// T151: the calls an intake before V3-17 cut as incomplete, their response and done still in the kept capture file, are
// completed once by the first intake after the upgrade, said in one line.
import { expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import type { CapturedCallCreation } from "../records";
import { Records } from "../records";
import { Calls } from ".";
import {
	callLines,
	folderWith,
	NOW,
	SSE,
	tagsOf,
} from "./capture-fixture-files";

/** A call cut as V3-17's race cut it: read open, its process taken for gone, its response and done written after. */
function cutCall(pid: number, options: { responseWritten: boolean }) {
	const made = folderWith();
	const [start, body, ...rest] = callLines(pid, 1, NOW - 500, tagsOf("think"));
	writeFileSync(made.file(pid), `${start}\n${body}\n`);
	Calls.captured.readNow(made.records, { ...made.intake, isGone: () => true });
	if (options.responseWritten)
		writeFileSync(
			made.file(pid),
			`${[start, body, ...rest].join("\n")}\n${JSON.stringify({ type: "status", phase: "exit", t: NOW, pid })}\n`,
		);
	return made;
}

const callOf = (records: Records) => records.captured.ofRun("lg-run-1")[0];
const saidOf = (records: Records) =>
	Records.takeSaidOnce(records.project.recordsFolder);

function startOnce(
	made: ReturnType<typeof folderWith>,
	keptCall?: (call: CapturedCallCreation) => void,
) {
	Calls.captured
		.startIntake(made.records, {
			...made.intake,
			isGone: () => true,
			...(keptCall ? { keptCall } : {}),
		})
		.stop();
}

test("T151: a call an earlier intake cut, its response in the kept file, is completed once and said in one line", () => {
	const made = cutCall(21, { responseWritten: true });
	expect(callOf(made.records)?.error).toBe("incomplete");
	const kept: CapturedCallCreation[] = [];
	startOnce(made, (call) => kept.push(call));
	const call = callOf(made.records);
	expect(call?.error).toBeUndefined();
	expect(call?.status).toBe(200);
	expect(call?.doneAt).toBe(new Date(NOW - 491).toISOString());
	expect(Buffer.from(call?.responseBody ?? []).toString()).toBe(SSE);
	expect(made.records.captured.ofRun("lg-run-1")).toHaveLength(1);
	// its run's end moves to the call's done, as a kept call moves it
	expect(kept.map((each) => each.doneAt)).toEqual([
		new Date(NOW - 491).toISOString(),
	]);
	expect(saidOf(made.records)).toBe(
		"completed 1 call an earlier intake had cut (V3-17)",
	);
	// T151b: an Activity row too, the page's for good
	made.records.activity.addSaidOnce();
	expect(made.records.activity.tail(10).map((row) => row.text)).toContain(
		"completed 1 call an earlier intake had cut (V3-17)",
	);

	// a second start changes nothing and says nothing
	startOnce(made, (each) => kept.push(each));
	expect(kept).toHaveLength(1);
	expect(saidOf(made.records)).toBeUndefined();
});

test("T151: the repair runs once: a call cut after it is left as it is", () => {
	const made = folderWith();
	startOnce(made);
	const [start, body, ...rest] = callLines(23, 1, NOW - 500, tagsOf("think"));
	writeFileSync(made.file(23), `${start}\n${body}\n`);
	Calls.captured.readNow(made.records, { ...made.intake, isGone: () => true });
	writeFileSync(made.file(23), `${[start, body, ...rest].join("\n")}\n`);
	startOnce(made);
	expect(callOf(made.records)?.error).toBe("incomplete");
	expect(saidOf(made.records)).toBeUndefined();
});

test("T151: a cut call whose capture file is gone stays incomplete, nothing said", () => {
	const made = cutCall(22, { responseWritten: true });
	rmSync(made.file(22));
	startOnce(made);
	expect(callOf(made.records)?.error).toBe("incomplete");
	expect(saidOf(made.records)).toBeUndefined();
});

test("T151: a truly incomplete call, no response in its file, stays incomplete, nothing said", () => {
	const made = cutCall(24, { responseWritten: false });
	startOnce(made);
	expect(callOf(made.records)?.error).toBe("incomplete");
	expect(saidOf(made.records)).toBeUndefined();
});

test("T151: a cut call whose process still runs is not touched", () => {
	const made = cutCall(25, { responseWritten: true });
	Calls.captured
		.startIntake(made.records, { ...made.intake, isGone: () => false })
		.stop();
	expect(callOf(made.records)?.error).toBe("incomplete");
});
