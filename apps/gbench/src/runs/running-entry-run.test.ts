// L-1, L-3: an app's invocation of a served graph is a run from its first line: running while the hook writes it, its
// calls and cost so far, closed by its `root_ended` line (success, or error when its stream threw) or by its process's
// end; the run header and the run's calls read the same calls at every read.
import { expect, test } from "bun:test";
import { appendFileSync, writeFileSync } from "node:fs";
import type { RunDetail } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { callLines, folderWith, NOW } from "../calls/capture-fixture-files";
import { callsResponse, runDetailResponse } from "../instance/read-api";
import type { Records } from "../records";
import { Runs } from ".";
import { FolderRuns } from "./folder-runs";

const lineAt = (t: number, fields: object) =>
	JSON.stringify({ t, pid: 5, ...fields });
const rootInvoke = lineAt(NOW - 1000, {
	type: "invoke",
	entry: "e1",
	root_run_id: "e1",
	graph: "intake",
	input: { userId: "u1" },
	configurable: {},
	endSaid: true,
});
const nestedInvoke = lineAt(NOW - 950, {
	type: "invoke",
	entry: "e2",
	root_run_id: "e1",
	parentEntry: "e1",
	seq: 0,
	graph: "profile_reading",
	input: {},
	configurable: {},
});
const rootEnded = (t: number, extra: object = {}) =>
	lineAt(t, { type: "root_ended", entry: "e1", root_run_id: "e1", ...extra });
// the hook tags a call with LangGraph's own run id, not the entry's: the run's calls are found through the entry
const callOf = (n: number, at: number, entry = "e1") =>
	callLines(5, n, at, {
		root_run_id: `lg-${entry}`,
		entry,
		node: "read",
		graph_id: entry === "e1" ? "intake" : "profile_reading",
	}).join("\n");

/** The capture folder and an intake read wired as the instance wires it. */
function liveCapture() {
	const made = folderWith();
	made.records.recordings.start();
	let processIsGone = false;
	const options = {
		...made.intake,
		isGone: () => processIsGone,
		keptCall: (call: Parameters<typeof Runs.keepAppRun>[2]) =>
			Runs.keepAppRun(made.records, made.folder, call, false),
		keptEntry: (invoked: Parameters<typeof Runs.keepEntry>[2]) =>
			Runs.keepEntry(made.records, made.folder, invoked),
		rootsClosed: (closings: Parameters<typeof Runs.closeEntryRuns>[1]) =>
			Runs.closeEntryRuns(made.records, closings),
	};
	return {
		records: made.records,
		folder: made.folder,
		write: (...lines: string[]) =>
			appendFileSync(made.file(5), `${lines.join("\n")}\n`),
		read: () => Calls.captured.readNow(made.records, options),
		processEnds: () => {
			processIsGone = true;
		},
		start: () => writeFileSync(made.file(5), ""),
	};
}

/** What the page's run header and its calls list say of the run, read as the page reads them. */
async function headerAndBody(records: Records, graphId: string) {
	const [listed] = records.runs.list({ graphId, limit: 1 });
	if (!listed) return undefined;
	const header = (await runDetailResponse(
		records,
		graphId,
		listed.name,
	).json()) as RunDetail;
	const body = await callsResponse(records, {
		graphId,
		run: listed.name,
	}).json();
	return { header, bodyCalls: (body as unknown[]).length };
}

test("a run exists as running after its first line, its calls grow with the header equal to the body, and its root_ended line closes it", async () => {
	const capture = liveCapture();
	capture.start();
	capture.write(rootInvoke);
	capture.read();
	let shown = await headerAndBody(capture.records, "intake");
	expect(shown?.header.status).toBe("running");
	expect(shown?.header.endedAt).toBeUndefined();
	expect(shown?.header.calls).toBe(0);
	expect(Runs.inProgress(capture.records).map((run) => run.runId)).toEqual([
		"e1",
	]);

	capture.write(callOf(1, NOW - 900));
	capture.read();
	shown = await headerAndBody(capture.records, "intake");
	expect(shown?.header.status).toBe("running");
	expect(shown?.header.calls).toBe(1);
	expect(shown?.bodyCalls).toBe(1);

	capture.write(callOf(2, NOW - 800));
	capture.read();
	shown = await headerAndBody(capture.records, "intake");
	expect(shown?.header.status).toBe("running");
	expect(shown?.header.calls).toBe(2);
	expect(shown?.bodyCalls).toBe(2);
	expect(shown?.header.endedAt).toBeUndefined();

	capture.write(rootEnded(NOW - 700));
	capture.read();
	shown = await headerAndBody(capture.records, "intake");
	expect(shown?.header.status).toBe("success");
	expect(shown?.header.endedAt).toBe(new Date(NOW - 700).toISOString());
	expect(shown?.header.calls).toBe(2);
	expect(shown?.bodyCalls).toBe(2);
	expect(Runs.inProgress(capture.records)).toEqual([]);
});

test("a root whose stream threw closes as error; its nested run, running with it, closes at its own last call", () => {
	const capture = liveCapture();
	capture.start();
	capture.write(rootInvoke, nestedInvoke, callOf(1, NOW - 900, "e2"));
	capture.read();
	expect(
		Runs.inProgress(capture.records)
			.map((run) => run.graphId)
			.sort(),
	).toEqual(["intake", "profile_reading"]);
	capture.write(rootEnded(NOW - 500, { error: "Error: boom" }));
	capture.read();
	const [root] = capture.records.runs.list({ graphId: "intake", limit: 1 });
	expect(root?.status).toBe("error");
	expect(root?.error).toBe("Error: boom");
	const [nested] = capture.records.runs.list({
		graphId: "profile_reading",
		limit: 1,
	});
	expect(nested?.status).toBe("success");
	expect(nested?.endedAt).toBe(new Date(NOW - 900 + 9).toISOString());
});

test("a root whose process ends before its root_ended line closes as error, even read by a later instance", () => {
	const capture = liveCapture();
	capture.start();
	capture.write(rootInvoke, callOf(1, NOW - 900));
	capture.read();
	// the next read is a later instance's: nothing of the first read is held in memory but the records
	capture.processEnds();
	capture.read();
	const [root] = capture.records.runs.list({ graphId: "intake", limit: 1 });
	expect(root?.status).toBe("error");
	expect(root?.error).toBe(Runs.PROCESS_ENDED_WORDS);
	expect(root?.endedAt).toBe(new Date(NOW - 900 + 9).toISOString());
});

test("an app's run left running is never asked of a server at the instance's start: the intake closes it", async () => {
	const capture = liveCapture();
	capture.start();
	capture.write(rootInvoke);
	capture.read();
	const runs = new FolderRuns(capture.records, {
		records: capture.records,
		folder: capture.folder,
		clock: () => new Date(NOW),
	} as never);
	runs.rejoinRunning();
	await Bun.sleep(10);
	expect(Runs.inProgress(capture.records).map((run) => run.runId)).toEqual([
		"e1",
	]);
});

test("waiting on an app's run reads its capture: its server gone, it waits for the root's end, never unreachable", async () => {
	const capture = liveCapture();
	capture.start();
	capture.write(rootInvoke);
	capture.read();
	capture.records.graphs.upsert({
		graphId: "intake",
		url: "http://127.0.0.1:2",
		language: "js",
		state: "cant-reach",
	});
	const runs = new FolderRuns(capture.records, {
		records: capture.records,
		folder: capture.folder,
		clock: () => new Date(NOW),
	} as never);
	const [run] = capture.records.runs.list({ graphId: "intake", limit: 1 });
	const waited = runs.wait({ graphId: "intake", name: run?.name ?? "" }, 5_000);
	capture.write(rootEnded(NOW - 700));
	capture.read();
	expect(await waited).toBe("success");
});

test("doc 1374: Activity says each app run's start and end, its row naming the run so the page links it", () => {
	const capture = liveCapture();
	capture.start();
	capture.write(rootInvoke, nestedInvoke);
	capture.read();
	capture.write(rootEnded(NOW - 500));
	capture.read();
	const rows = capture.records.activity
		.tail(10)
		.filter((row) => row.text.startsWith("run "));
	expect(rows.map((row) => [row.graphId, row.run, row.text])).toEqual([
		["intake", "r1", "run intake/r1 started"],
		["profile_reading", "r1", "run profile_reading/r1 started"],
		["intake", "r1", "run intake/r1 ended (success)"],
		["profile_reading", "r1", "run profile_reading/r1 ended (success)"],
	]);
	expect(rows.every((row) => row.kind === "event" && !row.act)).toBe(true);
});
