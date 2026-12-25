// T130: an app's recorded cases carry their store changes, built from their own recorded writes as the hook kept them, so
// a whole graph's reader reads a recorded run as it reads a replay. On the JS example's app, under the hook, in a test home.
import { afterAll, beforeAll, expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import {
	runIntakeApp,
	type StandIn,
	startStandIn,
} from "../../capture/capture-harness";
import { Calls } from "../calls";
import { git } from "../lib/git-fixture";
import type { VerbContext } from "../lib/verb-handler";
import { Records } from "../records";
import { Runs } from "../runs";
import { everyCaseChecked } from "./cases-checked.fixture";
import { listOf } from "./shop.fixture";
import { startVerb } from "./start-verb";

let standIn: StandIn;
beforeAll(async () => {
	standIn = await startStandIn();
});
afterAll(() => standIn.stop());

/** A project serving the JS example's two graphs, its records holding what the app's hook wrote. */
async function appRecorded({ outputs = true } = {}) {
	const root = mkdtempSync(join(tmpdir(), "gbench-app-store-"));
	const folder = join(root, "app");
	mkdirSync(folder);
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({
			graphs: {
				intake_js: "./intake.ts:graph",
				profile_reading_js: "./profile-reading.ts:graph",
			},
		}),
	);
	git(folder, "init", "-q", "-b", "main");
	git(folder, "add", ".");
	git(folder, "commit", "-qm", "the app");
	const clock = () => new Date();
	const records = Records.open(folder, { home: root, clock });
	records.recordings.start();
	// the app run under the hook, writing into the project's capture folder as `gbench record` has it
	const captureDir = records.project.captureFolder;
	mkdirSync(captureDir, { recursive: true });
	writeFileSync(
		join(captureDir, "hook.json"),
		JSON.stringify({ servedGraphs: ["intake_js", "profile_reading_js"] }),
	);
	const ran = await runIntakeApp(standIn.url, ["invocations=2"], {
		captureDir,
		isVersionServer: false,
	});
	expect(ran.output.error).toBeUndefined();
	// as a hook before T134 wrote them: no output lines
	if (!outputs)
		for (const name of readdirSync(captureDir).filter((each) =>
			each.endsWith(".jsonl"),
		)) {
			const path = join(captureDir, name);
			writeFileSync(
				path,
				readFileSync(path, "utf8")
					.split("\n")
					.filter((each) => !each.includes('"type":"invoke_output"'))
					.join("\n"),
			);
		}
	Calls.captured.readNow(records, {
		folder: records.project.captureFolder,
		clock,
		isGone: () => true,
		keptCall: (call: Parameters<typeof Runs.keepAppRun>[2]) =>
			Runs.keepAppRun(records, folder, call, false),
		rootsClosed: (closings: Parameters<typeof Runs.closeEntryRuns>[1]) =>
			Runs.closeEntryRuns(records, closings),
		keptEntry: (invoke: Parameters<typeof Runs.keepEntry>[2]) =>
			Runs.keepEntry(records, folder, invoke),
		keptOutput: (said: Parameters<typeof Runs.keepEntryOutput>[1]) =>
			Runs.keepEntryOutput(records, said),
	});
	const context: VerbContext<Records> = {
		folder,
		clock,
		authHeader: undefined,
		records,
	};
	const start = (
		typed: string,
		flags: Record<string, boolean> = {},
	): Promise<VerbAnswer> =>
		startVerb(context, {
			verb: "start",
			args: [resolve(folder, typed)],
			typed,
			flags,
			folder,
		} as never);
	return { folder, records, start, checked: () => everyCaseChecked(context) };
}

const filled = (text: string, graph: string, run = "r1") =>
	text
		.replace(
			'"<fill: what the person wants to see, in their words>"',
			"Profiles that say only what the notes say",
		)
		.replace(
			'"<fill: a name>": "<fill: which of two is better, a criterion in plain words>"',
			"true to the notes: Which profile says only what its note says?",
		)
		.replace(/ {2}cases: {2}#.*\n.*\n/, listOf([run], graph));

test("T130, H-1: a recorded app case's reader gets the store changes its run wrote, a write the app never read first as `before not read`, never 'gives nothing'", async () => {
	// recorded before T134: no output kept, so the store is all a reader reads
	const { records, start, checked } = await appRecorded({ outputs: false });
	// H-1: the two runs differ only in writes no run reads, so they start on one seed: one case
	expect(records.poolOf("profile_reading_js")).toHaveLength(1);
	await start("profile_reading_js");
	const path = join(
		records.project.folder,
		"experiments",
		"profile_reading_js.yaml",
	);
	writeFileSync(
		path,
		`${filled(readFileSync(path, "utf8"), basename(path, ".yaml"))}  read: writes\n`,
	);
	const readers = join(records.project.recordsFolder, "readers");
	mkdirSync(readers, { recursive: true });
	const given = join(records.project.recordsFolder, "writes-given.jsonl");
	// the reader: the keys its run wrote, from store.changes; nothing when it wrote none
	writeFileSync(
		join(readers, "writes.mjs"),
		`import { appendFileSync } from "node:fs"; export default ({ store }) => { appendFileSync(${JSON.stringify(given)}, JSON.stringify(store?.changes ?? null) + "\\n"); const keys = (store?.changes ?? []).map((change) => change.key); return keys.length ? "wrote " + keys.join(", ") : null; };`,
	);
	const started = await start("experiments/profile_reading_js.yaml");
	expect(started.exit).toBe(EXIT.done);
	const said = checked().join("\n");
	expect(said).not.toContain("reader writes gives nothing");
	// what it wrote over is never read by the hook (H-1): nothing is guessed back as its seed's
	expect(said).not.toContain("wrote only what its seed already held");
	const seen = readFileSync(given, "utf8").trim().split("\n");
	expect(seen).toHaveLength(1);
	// profile_reading_js wrote w-1 over the app's own, never read: a write, its before not read
	expect(JSON.parse(seen[0] ?? "null")).toEqual([
		expect.objectContaining({
			namespace: ["profile_writes", "u1"],
			key: "w-1",
			change: "write",
			beforeNotRead: true,
		}),
	]);
}, 120_000);

test("T130: a root case's recorded store changes hold what its nested graphs wrote too, as a replay of it shows", async () => {
	const { records, start, checked } = await appRecorded();
	await start("intake_js");
	const path = join(records.project.folder, "experiments", "intake_js.yaml");
	writeFileSync(
		path,
		`${filled(readFileSync(path, "utf8"), basename(path, ".yaml"))}  read: writes\n`,
	);
	const readers = join(records.project.recordsFolder, "readers");
	mkdirSync(readers, { recursive: true });
	const given = join(records.project.recordsFolder, "writes-given.jsonl");
	writeFileSync(
		join(readers, "writes.mjs"),
		`import { appendFileSync } from "node:fs"; export default ({ store }) => { appendFileSync(${JSON.stringify(given)}, JSON.stringify((store?.changes ?? []).map((change) => change.change + " " + change.key)) + "\\n"); return "read"; };`,
	);
	await start("experiments/intake_js.yaml");
	checked();
	const [first] = readFileSync(given, "utf8").trim().split("\n");
	// profile_reading_js, nested in it, wrote w-1; intake_js itself wrote w-2 and removed w-0: none read first (H-1)
	expect(JSON.parse(first ?? "[]").sort()).toEqual([
		"remove w-0",
		"write w-1",
		"write w-2",
	]);
}, 120_000);

test("T134: a recorded app case's reader reads its run's output as kept by the hook; a try checks it, no 'replays only'", async () => {
	const { records, start, checked } = await appRecorded();
	await start("profile_reading_js");
	const path = join(
		records.project.folder,
		"experiments",
		"profile_reading_js.yaml",
	);
	writeFileSync(
		path,
		`${filled(readFileSync(path, "utf8"), basename(path, ".yaml"))}  read: notes\n`,
	);
	const readers = join(records.project.recordsFolder, "readers");
	mkdirSync(readers, { recursive: true });
	// the reader: the output's notes, nothing without an output
	writeFileSync(
		join(readers, "notes.mjs"),
		"export default ({ nodes }) => (nodes.at(-1)?.output?.notes ?? []).join(', ') || null;",
	);
	await start("experiments/profile_reading_js.yaml");
	const said = checked().join("\n");
	expect(said).not.toContain("reader notes gives nothing");
	expect(said).not.toContain("final state checked on replays only");
}, 120_000);
