// grades#1252 PR 1: the grades table (newest per grader and target, history kept), its purge, `gbench grade` (one and
// JSON lines), a run's case and the graph's version.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Records } from "../records";
import { gradeVerb } from "./grade-verb";
import { commitOf } from "./run-labels";
import { caseOf } from "./run-verbs";

const clock = () => new Date("2026-12-11T10:00:00Z");

function opened() {
	const home = mkdtempSync(join(tmpdir(), "gbench-grades-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	const run = { graphId: "agent", name: "r1" };
	records.runs.create({
		...run,
		threadId: "t1",
		runId: "lg-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt: clock().toISOString(),
	});
	for (const n of [1, 2])
		records.calls.add(run, {
			kind: "model",
			n,
			node: "think",
			path: ["think"],
			step: 1,
			state: "ended",
			source: "live",
		});
	records.labs.create({
		name: "w",
		source: { from: "new" },
		folder: join(folder, "w"),
	});
	records.variants.add({ name: "w", lab: "w", snapshot: "s", changes: [] });
	records.tries.add({
		variant: "w",
		round: 1,
		n: 1,
		kind: "try",
		status: "answered",
		cost: 0,
	} as never);
	const path = join(records.project.recordsFolder, "records.sqlite");
	return { records, context, folder, path };
}

const request = (
	args: string[],
	flags: Record<string, string | boolean> = {},
	inputText?: string,
) => ({
	verb: "grade" as const,
	args,
	flags,
	folder: "",
	...(inputText === undefined ? {} : { inputText }),
});

test("grades: the newest per grader and target wins, history kept, graders apart, filters", () => {
	const { records } = opened();
	const call = { kind: "call" as const, graphId: "agent", run: "r1", n: 1 };
	records.grades.add({ target: call, ok: false, why: "first", by: "ids" });
	records.grades.add({ target: call, ok: true, why: "regraded", by: "ids" });
	records.grades.add({
		target: call,
		ok: false,
		why: "other grader",
		by: "terms",
	});
	records.grades.add({
		target: { kind: "try", variant: "w", n: 1 },
		ok: true,
		why: "t",
		by: "ids",
	});
	const ofRun = records.grades.list({ graphId: "agent", run: "r1" });
	expect(ofRun.map((g) => [g.by, g.ok, g.why])).toEqual([
		["ids", true, "regraded"],
		["terms", false, "other grader"],
	]);
	expect(
		records.grades.list({ graphId: "agent", run: "r1", by: "ids" }),
	).toHaveLength(1);
	expect(records.grades.list({ variant: "w" }).map((g) => g.target)).toEqual([
		{ kind: "try", variant: "w", n: 1 },
	]);
});

test("grade: a run, a call and a try graded; @last resolved; refusals exit 2", async () => {
	const { context, records } = opened();
	const by = { why: "ids ok", by: "grade-ids" };
	expect(
		(await gradeVerb(context, request(["agent/r1", "pass"], by))).exit,
	).toBe(EXIT.done);
	const call = await gradeVerb(
		context,
		request(["agent/@last/0002", "fail"], by),
	);
	expect(call.exit).toBe(EXIT.done);
	expect(call.text).toContain("graded agent/r1/0002: fail (by grade-ids)");
	expect(
		(await gradeVerb(context, request(["v:w/t:1", "pass"], by))).exit,
	).toBe(EXIT.done);
	expect(records.grades.list({ graphId: "agent", run: "r1" })).toHaveLength(2);
	for (const [args, flags] of [
		[["agent/r1/0009", "pass"], by],
		[["agent/r1/0001:messages[0]", "pass"], by],
		[["v:w", "pass"], by],
		[["v:w/t:1/ask:1", "pass"], by],
		[["lab:w", "pass"], by],
		[["agent/r1", "good"], by],
		[["agent/r1", "pass"], { why: "two\nlines", by: "g" }],
		[["agent/r1", "pass"], { why: "w", by: "bad name" }],
	] as const)
		expect(
			(await gradeVerb(context, request([...args], { ...flags }))).exit,
		).toBe(EXIT.refused);
});

test("grade -: JSON lines, blank skipped, a bad line named, the others kept, exit 1", async () => {
	const { context, records } = opened();
	const lines = [
		JSON.stringify({
			target: "agent/r1/0001",
			grade: "pass",
			why: "a",
			by: "ids",
		}),
		"",
		JSON.stringify({
			target: "agent/r1/0009",
			grade: "pass",
			why: "b",
			by: "ids",
		}),
		JSON.stringify({
			target: "v:w/t:1",
			grade: "fail",
			why: "c",
			by: "ids",
			source: "grade.ts@abc",
		}),
	].join("\n");
	const answer = await gradeVerb(context, request(["-"], {}, lines));
	expect(answer.exit).toBe(EXIT.failed);
	expect(answer.text).toContain("graded 2: 1 pass, 1 fail (by ids); refused 1");
	expect(answer.text).toContain("line 3: no model call agent/r1/0009");
	expect(records.grades.list({ variant: "w" })[0]?.source).toBe("grade.ts@abc");
});

test("purge: no grade of a purged run, call or try survives, a try purged through its experiment included", () => {
	const { records, path } = opened();
	records.grades.add({
		target: { kind: "run", graphId: "agent", run: "r1" },
		ok: true,
		why: "r",
		by: "g",
	});
	records.grades.add({
		target: { kind: "call", graphId: "agent", run: "r1", n: 1 },
		ok: true,
		why: "c",
		by: "g",
	});
	records.grades.add({
		target: { kind: "try", variant: "w", n: 1 },
		ok: true,
		why: "t",
		by: "g",
	});
	records.purgeEverything();
	const raw = new Database(path, { strict: true });
	expect(
		(raw.query("SELECT COUNT(*) AS n FROM grades").get() as { n: number }).n,
	).toBe(0);
});

test("purge before: the grades of the purged runs and of tries of a purged experiment go", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-grades-purge-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	let now = new Date("2026-12-01T00:00:00Z");
	const records = Records.open(folder, { home, clock: () => now });
	records.recordings.start();
	records.runs.create({
		graphId: "agent",
		name: "r1",
		threadId: "t",
		runId: "lg",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt: now.toISOString(),
	});
	now = new Date("2026-12-01T00:01:00Z");
	records.recordings.stop();
	const raw = new Database(
		join(records.project.recordsFolder, "records.sqlite"),
		{ strict: true },
	);
	raw.run(
		"INSERT INTO experiments (id, question, mandate, state, opened, ended) VALUES (7, 'q', '{}', 'ended', ?, ?)",
		[now.toISOString(), now.toISOString()],
	);
	raw.run(
		"INSERT INTO verdicts (experiment, variant, kind, what, by, state, at) VALUES (7, 'vx', 'keep', 'w', 'p', 'filed', ?)",
		[now.toISOString()],
	);
	records.labs.create({
		name: "lx",
		source: {
			from: "call",
			address: "agent/r1/0001",
			graphId: "agent",
			node: "think",
			n: 1,
		} as never,
		folder: join(folder, "lx"),
	});
	records.variants.add({ name: "vx", lab: "lx", snapshot: "s", changes: [] });
	records.tries.add({
		variant: "vx",
		round: 1,
		n: 1,
		kind: "try",
		status: "answered",
		cost: 0,
		experiment: 7,
	} as never);
	records.grades.add({
		target: { kind: "run", graphId: "agent", run: "r1" },
		ok: true,
		why: "r",
		by: "g",
	});
	records.grades.add({
		target: { kind: "try", variant: "vx", n: 1 },
		ok: true,
		why: "t",
		by: "g",
	});
	now = new Date("2026-12-09T00:00:00Z");
	const selected = records.recordingsBefore(new Date("2026-12-05T00:00:00Z"));
	records.deleteRecordings(selected.recordingIds);
	expect(
		(raw.query("SELECT COUNT(*) AS n FROM grades").get() as { n: number }).n,
	).toBe(0);
});

test("case: --case wins and is checked; else --input-file's base name less its last extension; else none", () => {
	const base = { verb: "run" as const, args: [], folder: "" };
	expect(caseOf({ ...base, flags: { case: "c2" } })).toEqual({
		caseName: "c2",
	});
	expect("refused" in caseOf({ ...base, flags: { case: "a b" } })).toBe(true);
	expect(
		caseOf({ ...base, flags: {}, inputFile: "cases/cv/a.b.json" }),
	).toEqual({ caseName: "a.b" });
	expect(
		caseOf({ ...base, flags: {}, inputFile: "C:\\cases\\headline.json" }),
	).toEqual({ caseName: "headline" });
	expect(caseOf({ ...base, flags: {} })).toEqual({});
});

test("version: the commit; +<8 hex> when dirty (a tracked edit or an untracked file), stable, CRLF as LF", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-version-"));
	const git = (...args: string[]) =>
		Bun.spawnSync(["git", ...args], { cwd: folder, windowsHide: true });
	git("init", "-q");
	git("config", "user.email", "t@t");
	git("config", "user.name", "t");
	git("config", "core.autocrlf", "false");
	writeFileSync(join(folder, "a.txt"), "one\n");
	git("add", ".");
	git("commit", "-qm", "c");
	const clean = commitOf(folder);
	expect(clean).toMatch(/^[0-9a-f]{40}$/);
	writeFileSync(join(folder, "a.txt"), "two\n");
	const dirty = commitOf(folder);
	expect(dirty).toMatch(new RegExp(`^${clean}\\+[0-9a-f]{8}$`));
	expect(commitOf(folder)).toBe(dirty);
	writeFileSync(join(folder, "a.txt"), "one\n");
	writeFileSync(join(folder, "new.txt"), "x");
	expect(commitOf(folder)).toMatch(/\+[0-9a-f]{8}$/);
	expect(commitOf(mkdtempSync(join(tmpdir(), "gbench-nogit-")))).not.toContain(
		"+",
	);
});
