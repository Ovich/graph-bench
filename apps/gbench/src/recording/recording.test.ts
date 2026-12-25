// Recording: the bench always records while it runs, a bench that died leaves nothing open, and a run the hook wrote while
// no bench ran keeps its own times; the poll parses no run.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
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
import { stateOf } from "../instance/read-api";
import { folderHash } from "../lib/folder-hash";
import { localTimeOfDayText } from "../lib/local-time";
import { Records } from "../records";
import { Recording, recordVerb } from ".";
import { poolLines } from "./pool-status";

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

test("record on, typed out of habit, is one line; off is refused; neither opens nor closes anything", async () => {
	const { records, context } = freshProject();
	const [on, off] = [
		await recordVerb(context, request(["on"])),
		await recordVerb(context, request(["off"])),
	];
	expect([on.exit, on.text]).toEqual([
		0,
		"the bench always records while it runs",
	]);
	expect([off.exit, off.text]).toEqual([
		2,
		"the bench always records while it runs",
	]);
	expect((await recordVerb(context, request(["3"]))).exit).toBe(2);
	expect(records.recordings.list()).toEqual([]);
	expect(records.activity.tail(5)).toEqual([]);
});

test("a bench that died: the next start ends its recording with its last run, and what came since is this one's to read", () => {
	const { records } = freshProject();
	records.recordings.start();
	records.runs.create({
		graphId: "review_js",
		name: "r1",
		threadId: "t1",
		runId: "run-1",
		startedBy: "app",
		byBench: false,
		worktree: "",
		commit: "",
		status: "success",
		startedAt: "2026-12-10T10:05:00.000Z",
		endedAt: "2026-12-10T10:06:00.000Z",
	});
	const next = records.recordings.start();
	const [now, before] = records.recordings.list();
	expect(now?.id).toBe(next.id);
	expect(now?.endedAt).toBeUndefined();
	expect(before?.endedAt).toBe("2026-12-10T10:06:00.000Z");
	expect(records.recordings.keptSince()).toBe("2026-12-10T10:06:00.000Z");
	records.recordings.stop();
	expect(records.recordings.current()).toBeUndefined();
});

test("record alone says what was recorded: how many runs, the newest day's, and the line that lists them", async () => {
	const { records, context } = freshProject();
	expect((await recordVerb(context, request([]))).text).toContain(
		"no run recorded yet",
	);
	records.recordings.start();
	records.runs.create({
		graphId: "review_js",
		name: "r1",
		threadId: "t1",
		runId: "run-1",
		startedBy: "app",
		byBench: false,
		worktree: "",
		commit: "",
		status: "success",
	});
	const said = await recordVerb(context, request([]));
	expect(said.text).toContain("1 run recorded, the newest on 2026-12-10");
	expect(said.next).toEqual(["gbench show '@2026-12-10'"]);
});

test("the line says whose runs are kept, never since when: they go back further than the bench's start", () => {
	const { records } = freshProject();
	expect(Recording.keptWordsOf(records)).toBeUndefined();
	records.recordings.start();
	expect(Recording.statusLine(records)).toBe(
		"runs of project kept (all its checkouts) (no hooked app running)",
	);
});

test("T116a: no hooked app running says so, never taken for a capture under way; a hooked process writing here drops it", () => {
	const { records } = freshProject();
	records.recordings.start();
	expect(Recording.briefLine(records)).toMatch(
		/kept \(all its checkouts\) \(no hooked app running\)$/,
	);
	// this test's own process as the hooked app, its capture file here
	mkdirSync(records.project.captureFolder, { recursive: true });
	writeFileSync(
		join(records.project.captureFolder, `${process.pid}.jsonl`),
		"",
	);
	expect(Recording.briefLine(records)).toMatch(/kept \(all its checkouts\)$/);
});

test("the v6 records' runs are cleared by the upgrade (one format, recording-storage#1241)", () => {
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
});

test("the poll lists runs from stored rows only: no run summed, the switch beside them", () => {
	const { records } = freshProject();
	records.recordings.start();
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

test("store-capture §5: the bench writes hook.json (served ids, seed declarations) and the flag an older hook looks for, rewritten when gbench.json changes", () => {
	const { records, folder } = freshProject();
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
	Recording.keepHookSettings(records);
	expect(existsSync(join(records.project.captureFolder, "recording"))).toBe(
		true,
	);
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
});

test("store-capture §5: a gbench.json refused leaves no hook.json, and the brief's recording line says why, never silent", async () => {
	const { records, context, folder } = freshProject();
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({ graphs: { intake: "./a.ts:graph" } }),
	);
	writeFileSync(join(folder, "gbench.json"), JSON.stringify({ version: {} }));
	Recording.keepHookSettings(records);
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
		"runs that can fill a case, by served graph:\n  intake: none recorded",
	);
});

test("T39: the unnamed-graph advice only for a graph run since the bench before that no checkout serves, never a served id", () => {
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
	now += 1;
	worktree.recordings.stop();
	// since: the app's hook, in main, met one graph no checkout serves
	now += 60_000;
	worktree.recordings.start();
	now += 1000;
	unserved("LangGraph");
	// T102: a hook that said the app's frame that invoked it: the line names where to name the graph
	unserved("soft-skills", "C:/app/src/skills.ts:42");
	const ranAt = localTimeOfDayText(new Date(now).toISOString());
	const advice = poolLines(worktree).filter((each) =>
		each.startsWith("a run of graph"),
	);
	expect(advice).toEqual([
		`a run of graph "LangGraph" (not in langgraph.json), last run ${ranAt}: name it, compile({ name: "<its langgraph.json id>" })`,
		`a run of graph "soft-skills" (not in langgraph.json, invoked at C:/app/src/skills.ts:42), last run ${ranAt}: name it, compile({ name: "<its langgraph.json id>" })`,
	]);
	project.close();
});

test("a name no langgraph.json gives is said with when it last ran, whatever graph ran after it", () => {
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
	const before = localTimeOfDayText(new Date(now).toISOString());
	now += 3_600_000;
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
	unserved("LangGraph");
	const ranAt = {
		before,
		after: localTimeOfDayText(new Date(now).toISOString()),
	};
	expect(
		poolLines(project).filter((each) => each.startsWith("a run of graph")),
	).toEqual([
		`a run of graph "soft-skills" (not in langgraph.json), last run ${ranAt.before}: name it, compile({ name: "<its langgraph.json id>" })`,
		`a run of graph "undefined" (not in langgraph.json), last run ${ranAt.before}: name it, compile({ name: "<its langgraph.json id>" })`,
		`a run of graph "LangGraph" (not in langgraph.json), last run ${ranAt.after}: name it, compile({ name: "<its langgraph.json id>" })`,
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

test("H-1: a declared store.seed is said where recording is: the one call the hook makes to the app's store, the status line the brief and the page show, and doctor's line", () => {
	const { records, folder } = freshProject();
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
	expect(Recording.statusLine(records, undefined)).toBe(walk);
	records.close();
});
