// T106, v1's purge findings on seeded runs: a seeded run's captured calls name the version server's run id and the run's
// entry, and live in the version server's capture file; a purge by run or thread takes them (V1-48), a graph's purge
// names no file that holds none of its calls (V1-56), and a run whose calls went says none is kept (V1-60).
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Calls } from "../calls";
import {
	callLines,
	clock,
	folderWith,
	NOW,
	runWithModelCalls,
	tagsOf,
} from "../calls/capture-fixture-files";
import { CallReading } from "../calls/reading";
import { runCallsPart } from "../calls/reading/call-show";
import { Runs } from "../runs";
import { Versions } from "../versions";
import { purgeVerb } from "./purge-verb";

/** Pids no live process has, so their files are ended processes'. */
const VERSION_PID = 999_999_993;
const APP_PID = 999_999_994;

/** Two seeded runs of soft_skills, each one call, in the version server's file; agent's own run in the project's. */
function seededProject() {
	const made = folderWith();
	const { records, folder } = made;
	const intake = {
		...made.intake,
		keptCall: (call: Parameters<typeof Runs.keepAppRun>[2]) =>
			Runs.keepAppRun(records, folder, call, false),
		rootsClosed: (closings: Parameters<typeof Runs.closeEntryRuns>[1]) =>
			Runs.closeEntryRuns(records, closings),
		keptEntry: (
			line: Parameters<typeof Runs.keepEntry>[2],
			_file: string,
			seeded?: Parameters<typeof Runs.keepEntry>[3],
		) => Runs.keepEntry(records, folder, line, seeded),
	};
	const versionFolder = join(
		records.project.captureFolder,
		"versions",
		"original",
	);
	mkdirSync(versionFolder, { recursive: true });
	const lines = [0, 1].flatMap((index) => {
		const replay = `seeded-run:${index}`;
		Versions.writeSeedFile(records, replay, {
			case: "soft",
			namespaces: [["documents", "u1"]],
			items: [{ namespace: ["documents", "u1"], key: "cv", value: index }],
		});
		const at = NOW - 60_000 + index * 1000;
		return [
			JSON.stringify({
				type: "invoke",
				t: at,
				pid: VERSION_PID,
				entry: `s${index}`,
				root_run_id: `s${index}`,
				run_id: `vs-run-${index}`,
				thread: `thread-${index}`,
				replay,
				graph: "soft_skills",
				input: {},
				configurable: {},
			}),
			...callLines(
				VERSION_PID,
				index,
				at + 10,
				{
					run_id: `vs-run-${index}`,
					entry: `s${index}`,
					assistant_id: "soft_skills",
					node: "write",
				},
				{ request: '{"model":"claude-haiku-5-5"}' },
			),
		];
	});
	const versionFile = join(versionFolder, `${VERSION_PID}.jsonl`);
	writeFileSync(versionFile, `${lines.join("\n")}\n`);
	runWithModelCalls(records, ["think"]);
	writeFileSync(
		made.file(APP_PID),
		`${callLines(APP_PID, 1, NOW - 300, tagsOf("think")).join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	const context = { folder, clock, authHeader: undefined, records };
	const runOf = (entry: string) => {
		const run = records.runs.ofRunId(entry);
		if (!run) throw new Error(`no run of ${entry}`);
		return run;
	};
	const callsOf = (entry: string) =>
		CallReading.read(records, runOf(entry)).filter(
			(read) => read.record.kind === "model",
		).length;
	const reread = () => Calls.captured.readNow(records, intake);
	return { records, context, versionFile, runOf, callsOf, reread };
}

const purgeRequest = (args: string[]) => ({
	verb: "purge" as const,
	args,
	flags: {},
	folder: "",
});

test("V1-48: purge <graph>/<run> takes a seeded run's captured call, out of the version server's file too", async () => {
	const { context, versionFile, runOf, callsOf, reread } = seededProject();
	expect([callsOf("s0"), callsOf("s1")]).toEqual([1, 1]);
	const { name } = runOf("s0");
	const purged = await purgeVerb(
		context,
		purgeRequest([`soft_skills/${name}`]),
	);
	expect(purged.text).toContain(
		`purged 1 captured call of soft_skills/${name}`,
	);
	expect([callsOf("s0"), callsOf("s1")]).toEqual([0, 1]);
	const kept = readFileSync(versionFile, "utf8");
	expect(kept).not.toContain(`"id":"${VERSION_PID}-0"`);
	expect(kept).toContain(`"id":"${VERSION_PID}-1"`);
	// read again, it does not come back
	reread();
	expect(callsOf("s0")).toBe(0);
});

test("V1-48: purge <graph>/thread:<id> takes the seeded run's captured call of that thread", async () => {
	const { context, runOf, callsOf } = seededProject();
	const { threadId } = runOf("s1");
	const purged = await purgeVerb(
		context,
		purgeRequest([`soft_skills/thread:${threadId}`]),
	);
	expect(purged.text).toContain("purged 1 captured call");
	expect([callsOf("s0"), callsOf("s1")]).toEqual([1, 0]);
});

test("V1-56: a graph's purge names no capture file that holds none of its calls", async () => {
	const { context, callsOf } = seededProject();
	const purged = await purgeVerb(context, purgeRequest(["agent"]));
	expect(purged.text).toContain("purged 1 captured call of agent");
	expect(purged.text).not.toContain("versions/original");
	expect(purged.text).not.toContain("other graphs");
	expect([callsOf("s0"), callsOf("s1")]).toEqual([1, 1]);
});

test("V1-60: a seeded run whose calls a purge took says no captured call is kept, never 'captured exactly'", async () => {
	const { records, context, runOf } = seededProject();
	const said = () => runCallsPart(context, runOf("s0")).lines.join("\n");
	expect(said()).not.toContain("no captured call kept");
	await purgeVerb(context, purgeRequest(["soft_skills"]));
	expect(records.captured.count()).toBe(1);
	expect(said()).toContain("seeded · no captured call kept");
	expect(said()).not.toContain("captured exactly");
});

test("T106b: thread: with an empty or blank id is refused, exit 2, and purges nothing", async () => {
	const { records, context } = seededProject();
	const before = records.captured.count();
	for (const typed of ["soft_skills/thread:", "soft_skills/thread:  "]) {
		const refusal = await purgeVerb(context, purgeRequest([typed]));
		expect(refusal.exit).toBe(2);
		expect(refusal.text).toContain("thread: needs an id, e.g. thread:<uuid>");
	}
	expect(records.captured.count()).toBe(before);
});

test("final-walk: a bare thread: (no graph) is refused as a blank thread id, never as a graph named thread:", async () => {
	const { records, context } = seededProject();
	const before = records.captured.count();
	for (const typed of ["thread:", "thread:  "]) {
		const refusal = await purgeVerb(context, purgeRequest([typed]));
		expect(refusal.exit).toBe(2);
		expect(refusal.text).toContain("thread: needs an id, e.g. thread:<uuid>");
		expect(refusal.text).not.toContain("no graph");
		expect(refusal.next.length).toBeGreaterThan(0);
	}
	expect(records.captured.count()).toBe(before);
});
