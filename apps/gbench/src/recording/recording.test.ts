// Recording (recording#D1-D7): off by default; on/off/on makes two recordings; a run started while off is not kept; a
// stop cuts a run in flight; the v6 records' runs go into `before recordings`; the poll parses no run.
import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VerbRequest } from "@graph-bench/contracts";
import {
	folderWith,
	clock as intakeClock,
	NOW,
} from "../calls/capture-fixture-files";
import { CaptureIntake } from "../calls/capture-intake";
import { stateOf } from "../instance/read-api";
import { folderHash } from "../lib/folder-hash";
import { freeLoopbackPort } from "../lib/free-port";
import { localTimeText } from "../lib/local-time";
import { parseCommand } from "../lib/verb-table";
import { Records } from "../records";
import { Runs } from "../runs";
import { FolderRuns } from "../runs/folder-runs";
import { RECORDING_FLAG_FILE, Recording, recordVerbWith } from ".";
import { poolLines } from "./pool-status";

const recordVerb = recordVerbWith(Runs.cutRecording, () => undefined);

const clock = () => new Date("2026-12-10T10:00:00Z");

function freshProject() {
	const home = mkdtempSync(join(tmpdir(), "gbench-recording-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	return { home, folder, records, context };
}

const request = (args: string[]): VerbRequest => ({
	verb: "record",
	args,
	flags: {},
	folder: "",
});

test("off by default; on, off, on makes two recordings, the capture flag following the switch", async () => {
	const { records, context } = freshProject();
	const flag = join(records.project.captureFolder, RECORDING_FLAG_FILE);
	expect(Recording.switchOf(records)).toEqual({ on: false });
	expect((await recordVerb(context, request([]))).text).toContain(
		"recording: off",
	);
	await recordVerb(context, request(["on"]));
	expect(Recording.switchOf(records).on).toBe(true);
	expect(existsSync(flag)).toBe(true);
	await recordVerb(context, request(["off"]));
	expect(Recording.switchOf(records)).toEqual({ on: false });
	expect(existsSync(flag)).toBe(false);
	await recordVerb(context, request(["on"]));
	const all = records.recordings.list();
	expect(all).toHaveLength(2);
	expect(all[0]?.endedAt).toBeUndefined();
	expect(all[1]?.endedAt).toBeDefined();
	// on while on opens no second recording
	await recordVerb(context, request(["on"]));
	expect(records.recordings.list()).toHaveLength(2);
	expect((await recordVerb(context, request(["sideways"]))).exit).toBe(2);
});

test("record on asks for no leave: one line, whatever was recorded before, and it records", async () => {
	const { context } = freshProject();
	await recordVerb(context, request(["on"]));
	await recordVerb(context, request(["off"]));
	const on = await recordVerb(context, request(["on"]));
	expect(on.exit).toBe(0);
	expect(`${on.text} ${on.next.join(" ")}`).not.toContain("--ok");
	expect(Recording.switchOf(context.records).on).toBe(true);
	const parsed = parseCommand(["record", "on"]);
	expect("entry" in parsed && parsed.args).toEqual(["on"]);
});

test("C3 #15: record on and off end on what comes next, never the line that undoes them", async () => {
	const { context } = freshProject();
	const notOn = await recordVerb(context, request(["off"]));
	expect([notOn.text, notOn.next]).toEqual([
		"recording: off (it was not on)",
		[],
	]);
	const on = await recordVerb(context, request(["on"]));
	// nothing to do but go on: the printer points to the bare gbench (T116d)
	expect(on.next).toEqual([]);
	// a recording that kept no run has nothing to list
	expect((await recordVerb(context, request(["off"]))).next).toEqual([]);
	await recordVerb(context, request(["on"]));
	const kept = context.records.recordings.current();
	context.records.runs.create({
		graphId: "review_js",
		name: "r1",
		threadId: "thread-1",
		runId: "run-1",
		startedBy: "gbench",
		byBench: true,
		worktree: "",
		commit: "",
		status: "success",
	});
	const off = await recordVerb(context, request(["off"]));
	expect(off.next).toEqual([`gbench record ${kept?.id}`]);
});

test("record off reads the hook's files first: the last runs written before it are in the recording it closes", async () => {
	const { records, intake, file, folder } = folderWith();
	const context = {
		folder,
		clock: intakeClock,
		authHeader: undefined,
		records,
	};
	await recordVerb(context, request(["on"]));
	const id = records.recordings.current()?.id as number;
	const hooked = CaptureIntake.start(records, {
		...intake,
		keptEntry: (invoked: Parameters<typeof Runs.keepEntry>[2]) =>
			Runs.keepEntry(records, folder, invoked),
	});
	// no tick of the intake after this: only `record off` can read it
	hooked.stop();
	const invoked = {
		t: NOW - 1000,
		pid: 5,
		type: "invoke",
		entry: "e1",
		root_run_id: "e1",
		graph: "intake",
		input: { userId: "u1" },
		configurable: {},
	};
	writeFileSync(file(5), `${JSON.stringify(invoked)}\n`);
	expect(records.runs.ofRunId("e1")).toBeUndefined();
	const off = await recordVerb(context, request(["off"]));
	expect(off.next).toEqual([`gbench record ${id}`]);
	expect(records.recordings.list()).toMatchObject([{ id, runCount: 1 }]);
	expect(records.runs.ofRunId("e1")?.graphId).toBe("intake");
});

test("on, the answer, the brief's line and doctor's say since when and until what", async () => {
	const { records, context } = freshProject();
	const on = await recordVerb(context, request(["on"]));
	const since =
		/^recording on for project \(all its checkouts\) \(rec \d+, since [\d: -]+\)/;
	expect(on.text).toMatch(since);
	expect(on.text).toContain("every run is kept until: gbench record off");
	expect(Recording.briefLine(records)).toMatch(since);
	expect(Recording.onSinceOf(records)).toMatch(since);
	await recordVerb(context, request(["off"]));
	expect(Recording.onSinceOf(records)).toBeUndefined();
	expect(Recording.briefLine(records)).toStartWith("recording: off");
});

test("F29: on since an earlier day, the line says the day too", () => {
	const { records, context } = freshProject();
	Recording.start(context, "the page");
	const at = localTimeText(clock().toISOString());
	expect(at).toStartWith("2026-12-10 ");
	expect(Recording.statusLine(records)).toContain(
		`, since ${at}, by the page)`,
	);
});

test("V4-7: off, the line says the last recording and the runs it kept, the one line the brief and the page say", async () => {
	const { records, context } = freshProject();
	expect(Recording.statusLine(records)).toBe(
		"recording: off · nothing new is kept",
	);
	await recordVerb(context, request(["on"]));
	await recordVerb(context, request(["off"]));
	const id = records.recordings.list()[0]?.id;
	expect(Recording.statusLine(records)).toBe(
		`recording: off · rec ${id} kept 0 runs · nothing new is kept`,
	);
	expect(Recording.briefLine(records).split("\n")[0]).toBe(
		Recording.statusLine(records),
	);
	expect(Recording.briefLine(records)).toContain(
		"to keep runs: gbench record on, or Record on the page",
	);
});

test("V4-7b: the page's Record switch stamps its recording by the page; never one the CLI turned on", async () => {
	const { records, context } = freshProject();
	Recording.start(context, "the page");
	expect(Recording.onSinceOf(records)).toMatch(/, by the page\)/);
	await recordVerb(context, request(["off"]));
	expect(Recording.onSinceOf(records)).toBeUndefined();
	await recordVerb(context, request(["on"]));
	Recording.start(context, "the page");
	expect(Recording.onSinceOf(records)).not.toContain("by the page");
});

test("T116a: on with no hooked app running says so, never taken for a capture under way; a hooked process writing here drops it", async () => {
	const { records, context } = freshProject();
	await recordVerb(context, request(["on"]));
	expect(Recording.briefLine(records)).toMatch(
		/since [\d: -]+\) \(no hooked app running\)$/,
	);
	// this test's own process as the hooked app, its capture file here
	mkdirSync(records.project.captureFolder, { recursive: true });
	writeFileSync(
		join(records.project.captureFolder, `${process.pid}.jsonl`),
		"",
	);
	expect(Recording.briefLine(records)).toMatch(/since [\d: -]+\)$/);
});

test("record <n> --from/--to reads a local time window; a time it cannot read is refused", async () => {
	const { context } = freshProject();
	await recordVerb(context, request(["on"]));
	const id = String(context.records.recordings.list()[0]?.id);
	const windowed = (flags: Record<string, string>) =>
		recordVerb(context, { ...request([id]), flags });
	expect((await windowed({ from: "17:07", to: "17:10" })).text).toContain(
		"no run in that window",
	);
	expect((await windowed({ from: "5pm" })).exit).toBe(2);
});

// A server that answers one run: its stream sends the run's metadata, then waits; the run goes on until it is told.
// a port the system gives: two suites at once never share one
const port = freeLoopbackPort();
let release: (() => void) | undefined;
const fakeServer = Bun.serve({
	hostname: "127.0.0.1",
	port,
	idleTimeout: 0,
	fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/threads" && request.method === "POST")
			return Response.json({ thread_id: "thread-1" });
		if (path.endsWith("/runs/stream")) {
			const body = new ReadableStream({
				start(controller) {
					controller.enqueue(
						new TextEncoder().encode(
							'event: metadata\ndata: {"run_id":"run-1"}\n\n',
						),
					);
					release = () => {
						try {
							controller.close();
						} catch {}
					};
				},
			});
			return new Response(body, {
				headers: { "content-type": "text/event-stream" },
			});
		}
		if (path === "/threads/thread-1")
			return Response.json({
				thread_id: "thread-1",
				status: "busy",
				created_at: "2026-12-10T10:00:00Z",
				updated_at: "2026-12-10T10:00:00Z",
				metadata: {},
			});
		return new Response("not found", { status: 404 });
	},
});
afterAll(() => {
	release?.();
	fakeServer.stop(true);
});

function attachedRuns() {
	const project = freshProject();
	project.records.servers.upsert({
		url: `http://127.0.0.1:${port}`,
		language: "js",
		state: "up",
	});
	project.records.graphs.upsert({
		graphId: "review_js",
		url: `http://127.0.0.1:${port}`,
		language: "js",
		state: "up",
	});
	const runs = new FolderRuns(project.records, project.context);
	return { ...project, runs };
}

test("a run started while the bench does not record goes to its server and is not kept", async () => {
	const { records, runs } = attachedRuns();
	expect(runs.connectionOf("review_js")).toBeDefined();
	const started = await runs.start("review_js", {}, {});
	expect(started.recorded).toBe(false);
	expect(records.runs.list({ limit: 10 })).toHaveLength(0);
});

test("a stop cuts a run in flight: its status is cut, nothing after the stop is kept", () => {
	const { records, context } = attachedRuns();
	Recording.start(context);
	records.runs.create({
		graphId: "review_js",
		name: "r1",
		threadId: "thread-1",
		runId: "run-1",
		startedBy: "gbench",
		byBench: true,
		worktree: "",
		commit: "",
		status: "running",
	});
	expect(
		records.runs.get({ graphId: "review_js", name: "r1" })?.recording,
	).toBe(records.recordings.current()?.id);
	const closed = Recording.stop(context, Runs.cutRecording);
	expect(closed.map(({ cut }) => cut)).toEqual([1]);
	expect(records.runs.get({ graphId: "review_js", name: "r1" })?.status).toBe(
		"cut",
	);
	expect(records.recordings.list()[0]?.cut).toBe(1);
});

test("the v6 records' runs are cleared by the upgrade (one format, recording-storage#1241), and recording is off", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-recording-v6-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const first = Records.open(folder, { home, clock });
	first.runs.create({
		graphId: "review_js",
		name: "r1",
		threadId: "t1",
		runId: "run-1",
		startedBy: "gbench",
		byBench: true,
		worktree: "",
		commit: "",
		status: "success",
		startedAt: "2026-12-06T10:00:00Z",
		endedAt: "2026-12-06T10:01:00Z",
	});
	first.close();
	// as a v6 database had it: no recordings, the runs naming none
	const path = join(
		home,
		".graph-bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	const old = new Database(path);
	old.run("UPDATE runs SET recording = NULL");
	old.run("DELETE FROM recordings");
	old.run("UPDATE schema_version SET version = 6");
	old.close();
	const records = Records.open(folder, { home, clock });
	expect(records.recordings.list()).toEqual([]);
	expect(records.runs.list({ limit: 10 })).toEqual([]);
	expect(Recording.switchOf(records).on).toBe(false);
});

test("the poll lists runs from stored rows only: no run summed, the switch beside them", () => {
	const { records, context } = freshProject();
	Recording.start(context);
	records.runs.create({
		graphId: "review_js",
		name: "r1",
		threadId: "t1",
		runId: "run-1",
		startedBy: "gbench",
		byBench: true,
		worktree: "",
		commit: "",
		status: "success",
	});
	const state = stateOf({
		records,
		discovery: { assistantOf: () => undefined },
		instance: { port: 1, startedAt: "", version: "" },
	});
	expect(state.recording.on).toBe(true);
	expect(state.runs[0]).toEqual({
		graphId: "review_js",
		name: "r1",
		threadId: "t1",
		status: "success",
		startedAt: "2026-12-10T10:00:00.000Z",
		recording: records.recordings.current()?.id,
		byBench: true,
		startedBy: "gbench",
		calls: 0,
	});
	expect(state.runs[0]).not.toHaveProperty("cost");
	expect(state.runs[0]).not.toHaveProperty("readFromState");
});

test("store-capture §5: record on writes hook.json (served ids, seed declarations), rewritten when gbench.json changes; off takes it out", async () => {
	const { records, context, folder } = freshProject();
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({
			graphs: { intake: "./a.ts:graph", application: "./b.ts:graph" },
		}),
	);
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({
			store: { seed: [["documents", "{userId}"]] },
		}),
	);
	await recordVerb(context, request(["on"]));
	const file = join(records.project.captureFolder, "hook.json");
	expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
		servedGraphs: ["intake", "application"],
		seed: [["documents", "{userId}"]],
	});
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ store: { seed: [["profile"]] } }),
	);
	Recording.keepHookSettings(records);
	expect(JSON.parse(readFileSync(file, "utf8")).seed).toEqual([["profile"]]);
	await recordVerb(context, request(["off"]));
	expect(existsSync(file)).toBe(false);
});

test("store-capture §5: a gbench.json refused leaves no hook.json, and the brief's recording line says why, never silent", async () => {
	const { records, context, folder } = freshProject();
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({ graphs: { intake: "./a.ts:graph" } }),
	);
	writeFileSync(join(folder, "gbench.json"), JSON.stringify({ version: {} }));
	await recordVerb(context, request(["on"]));
	expect(existsSync(join(records.project.captureFolder, "hook.json"))).toBe(
		false,
	);
	expect(Recording.briefLine(records)).toContain(
		"store capture idle: hook.json not written: ",
	);
	expect(Recording.briefLine(records)).toContain('names "version"');
	writeFileSync(join(folder, "gbench.json"), "{}");
	expect(Recording.briefLine(records)).not.toContain("idle");
	expect(existsSync(join(records.project.captureFolder, "hook.json"))).toBe(
		true,
	);
	// V1-21: refused once one was written, it goes: the hook goes idle (`store_idle`), as said
	writeFileSync(join(folder, "gbench.json"), JSON.stringify({ tags: 7 }));
	expect(Recording.briefLine(records)).toContain(
		"tags is the path of a program",
	);
	expect(existsSync(join(records.project.captureFolder, "hook.json"))).toBe(
		false,
	);
	// V1-23: not JSON: the line to fix named, and the pool still said, by the graphs langgraph.json serves
	writeFileSync(join(folder, "gbench.json"), '{\n  "tags": [\n}');
	const status = (await recordVerb(context, request([]))).text;
	expect(status).toContain("gbench.json is not JSON at line 3: ");
	expect(status).toContain(
		"cases recorded, by served graph:\n  intake: no case recorded",
	);
});

/** Three checkouts' open recordings, as records from before recording was the project's hold them, the middle one's with a run going on. */
function threeRecordingsOpen() {
	const project = attachedRuns();
	const { records, home, folder } = project;
	const recordsFile = new Database(
		join(
			home,
			".graph-bench",
			"projects",
			folderHash(folder),
			"records.sqlite",
		),
	);
	const ids = ["one", "two", "three"].map((checkout) =>
		Number(
			recordsFile.run(
				"INSERT INTO recordings (started_at, checkout) VALUES (?, ?)",
				["2026-12-05T06:00:00Z", join(home, checkout)],
			).lastInsertRowid,
		),
	) as [number, number, number];
	const played = (name: string, status: "success" | "running") =>
		records.runs.create({
			graphId: "review_js",
			name,
			threadId: `thread-${name}`,
			runId: `run-${name}`,
			startedBy: "gbench",
			byBench: true,
			worktree: "",
			commit: "",
			status,
		});
	played("r1", "success");
	played("r2", "running");
	recordsFile.run("UPDATE runs SET recording = ? WHERE name = 'r2'", [ids[1]]);
	recordsFile.close();
	return { ...project, ids };
}

test("F20: one off closes every open recording of the project, whichever checkout opened it, and says what each kept", async () => {
	const { records, context, runs, ids } = threeRecordingsOpen();
	const [one, two, three] = ids;
	const off = await recordVerb(context, request(["off"]));
	expect(off.text).toBe(
		`recording: off · 3 recordings closed: rec ${three} kept 1 run; rec ${two} kept 1 run, 1 cut by stop; rec ${one} kept 0 runs`,
	);
	expect(off.next).toEqual([`gbench record ${three}`]);
	expect(records.activity.tail(1)[0]?.text).toBe(
		"recording off for project (all its checkouts): 2 runs kept, 1 cut by stop; nothing new is kept",
	);
	expect((await recordVerb(context, request([]))).text).toStartWith(
		"recording: off",
	);
	expect(Recording.briefLine(records)).toStartWith("recording: off");
	expect(Recording.onSinceOf(records)).toBeUndefined();
	expect(Recording.switchOf(records)).toEqual({ on: false });
	expect(Recording.summaries(records).map(({ live }) => live)).toEqual([
		false,
		false,
		false,
	]);
	expect(
		existsSync(join(records.project.captureFolder, RECORDING_FLAG_FILE)),
	).toBe(false);
	expect((await runs.start("review_js", {}, {})).recorded).toBe(false);
	expect(records.runs.list({ limit: 10 })).toHaveLength(2);
});

test("F20: the page's switch closes them all too, and on opens no other while one is open", async () => {
	const { records, context, ids } = threeRecordingsOpen();
	await recordVerb(context, request(["on"]));
	expect(records.recordings.list()).toHaveLength(3);
	expect(records.recordings.current()?.id).toBe(ids[2]);
	Recording.stop(context, Runs.cutRecording, "the page");
	expect(Recording.switchOf(records)).toEqual({ on: false });
	expect(records.recordings.list().every(({ endedAt }) => endedAt)).toBe(true);
});

test("Activity says recording in the page's words: the project, all its checkouts, never a recording's number (T15b)", async () => {
	const { records, context } = freshProject();
	await recordVerb(context, request(["on"]));
	const started = records.activity.tail(1)[0]?.text ?? "";
	expect(started).toBe(
		"recording on for project (all its checkouts): its runs are kept",
	);
	await recordVerb(context, request(["off"]));
	const stopped = records.activity.tail(1)[0]?.text ?? "";
	expect(stopped).toStartWith(
		"recording off for project (all its checkouts): 0 runs kept",
	);
	expect(`${started} ${stopped}`).not.toMatch(/\brec \d/);
});

test("T39: the unnamed-graph advice only for a graph run during this recording that no checkout serves, never a served id", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-unnamed-"));
	const [main, linked] = [join(home, "main"), join(home, "linked")];
	const old = ["cv_phase", "cv_a", "cv_b", "cv_c", "cv_d", "cv_e", "cv_f"];
	const serving = (folder: string, graphs: string[]) => {
		mkdirSync(folder);
		writeFileSync(
			join(folder, "langgraph.json"),
			JSON.stringify({
				graphs: Object.fromEntries(graphs.map((id) => [id, `./${id}.ts:g`])),
			}),
		);
	};
	serving(main, ["intake", ...old]);
	serving(linked, ["intake"]);
	let now = Date.parse("2026-12-20T10:00:00Z");
	const project = Records.open(main, { home, clock: () => new Date(now) });
	const run = (graphId: string, worktree: string) =>
		project.runs.create({
			graphId,
			name: graphId,
			threadId: `t-${graphId}`,
			runId: `r-${graphId}`,
			startedBy: "app",
			byBench: false,
			worktree,
			commit: "",
		});
	const unserved = (graph: string, at?: string) =>
		appendFileSync(
			join(project.project.captureFolder, "7.jsonl"),
			`${JSON.stringify({ t: now, pid: 7, type: "status", phase: "unserved_graph", graph, ...(at ? { at } : {}) })}\n`,
		);
	// earlier: main served and ran its 7 graphs; the worktree recorded a graph since gone, and its hook an unnamed one
	project.recordings.start();
	for (const graph of old) run(graph, main);
	project.recordings.stop();
	const worktree = Records.at(project, linked);
	worktree.recordings.start();
	run("gone_graph", linked);
	mkdirSync(project.project.captureFolder, { recursive: true });
	unserved("OldUnnamed");
	worktree.recordings.stop();
	// this recording: the app's hook, in main, met one graph no checkout serves
	now += 60_000;
	worktree.recordings.start();
	now += 1000;
	unserved("LangGraph");
	// T102: a hook that said the app's frame that invoked it: the line names where to name the graph
	unserved("soft-skills", "C:/app/src/skills.ts:42");
	const advice = poolLines(worktree).filter((each) =>
		each.startsWith("a run of graph"),
	);
	expect(advice).toEqual([
		'a run of graph "LangGraph" (not in langgraph.json): name it, compile({ name: "<its langgraph.json id>" })',
		'a run of graph "soft-skills" (not in langgraph.json, invoked at C:/app/src/skills.ts:42): name it, compile({ name: "<its langgraph.json id>" })',
	]);
	project.close();
});

test("T133: a name run only before a served graph's newer runs (a rename since) is said '(old runs only)'; one still run is said plain", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-renamed-"));
	const main = join(home, "main");
	mkdirSync(main);
	writeFileSync(
		join(main, "langgraph.json"),
		JSON.stringify({ graphs: { soft_skills: "./s.ts:g" } }),
	);
	let now = Date.parse("2026-12-20T10:00:00Z");
	const project = Records.open(main, { home, clock: () => new Date(now) });
	const unserved = (graph: string) =>
		appendFileSync(
			join(project.project.captureFolder, "7.jsonl"),
			`${JSON.stringify({ t: now, pid: 7, type: "status", phase: "unserved_graph", graph })}\n`,
		);
	mkdirSync(project.project.captureFolder, { recursive: true });
	project.recordings.start();
	now += 1000;
	// before the rename: the app ran it under its old name, and one with no name at all
	unserved("soft-skills");
	unserved("undefined");
	now += 1000;
	// renamed: the served id runs since
	project.runs.create({
		graphId: "soft_skills",
		name: "r1",
		threadId: "t1",
		runId: "run-1",
		startedBy: "app",
		byBench: false,
		worktree: main,
		commit: "",
	});
	now += 1000;
	// still run after it, so still to name
	unserved("LangGraph");
	expect(
		poolLines(project).filter((each) => each.startsWith("a run of graph")),
	).toEqual([
		'a run of graph "soft-skills" (not in langgraph.json): name it, compile({ name: "<its langgraph.json id>" }) (old runs only)',
		'a run of graph "undefined" (not in langgraph.json): name it, compile({ name: "<its langgraph.json id>" }) (old runs only)',
		'a run of graph "LangGraph" (not in langgraph.json): name it, compile({ name: "<its langgraph.json id>" })',
	]);
	project.close();
});

test("T51: a graph with runs and no case says how many and why, the page's words too", () => {
	const { records, folder } = freshProject();
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({ graphs: { intake: "./a.ts:graph" } }),
	);
	for (const name of ["r1", "r2"])
		records.runs.create({
			graphId: "intake",
			name,
			runId: name,
			threadId: "t",
			startedBy: "graph-bench",
			byBench: true,
			worktree: "",
			commit: "",
		});
	expect(poolLines(records)).toContain(
		"  intake: 2 runs, none usable as a case (its server runs without the capture hook)",
	);
});

test("H-1: a declared store.seed is said where recording is: the one call the hook makes to the app's store, in record on, the status line the brief and the page show, and doctor's line", async () => {
	const { records, folder, context } = freshProject();
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({ graphs: { intake: "./src/intake.ts:graph" } }),
	);
	const said = "the hook lists nothing";
	expect(Recording.declaredWalkWords(records) ?? said).toBe(said);
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({
			store: { seed: [["documents"], ["profile", "{userId}"]] },
		}),
	);
	const walk =
		'the hook lists ["documents"], ["profile","{userId}"] once per run (declared in gbench.json)';
	expect(Recording.declaredWalkWords(records)).toBe(walk);
	const on = await recordVerb(context, request(["on"]));
	expect(on.text).toContain(` · ${walk} · every run is kept until`);
	expect(Recording.statusLine(records, undefined)).toContain(` · ${walk}`);
	records.close();
});
