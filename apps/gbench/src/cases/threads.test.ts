// What cases count as: the turns of one thread, or cases of one recorded input, as one; a case made before its thread was
// kept takes it from its recorded run.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CaseRecord, Records } from "../records";
import { Cases } from "./index";

const caseOf = (n: number, more: Partial<CaseRecord> = {}): CaseRecord => ({
	name: `c${n}`,
	tag: "t",
	graph: "app",
	node: "write",
	namespace: "",
	sourceRun: `r${n}`,
	taskId: `task-${n}`,
	step: 1,
	input: { messages: [{ content: `question ${n}` }] },
	asNode: "plan",
	configurable: {},
	startedAt: "2026-12-19T10:00:00.000Z",
	calls: 1,
	set: "tuning",
	added: "2026-12-19T10:00:00.000Z",
	...more,
});
const nine = (of: (n: number) => Partial<CaseRecord>) =>
	Array.from({ length: 9 }, (_, n) => caseOf(n, of(n)));
const threadsIn = (cases: CaseRecord[]) => Cases.countedOf(cases).threads;

test("9 cases, 9 runs, 2 threads, every input another: 2, as each later turn carries the earlier ones", () => {
	const cases = nine((n) => ({ thread: n < 4 ? "one" : "two" }));
	expect(new Set(cases.map(Cases.inputOf)).size).toBe(9);
	expect(Cases.countedOf(cases)).toEqual({ count: 9, threads: 2 });
});

test("one input recorded nine times is 1, whatever ids its runs were given; joined through a thread or an input alike", () => {
	const id = (n: number) => `0000000${n}-aaaa-4bbb-8ccc-dddddddddddd`;
	const same = nine((n) => ({
		thread: id(n),
		input: { messages: [{ id: id(n), content: "where is it?" }] },
		configurable: {
			thread_id: id(n),
			run_id: id(n),
			__request: n,
			tone: "warm",
		},
	}));
	expect(threadsIn(same)).toBe(1);
	// another config is another question, so is another node
	expect(
		threadsIn([
			caseOf(1, { input: { a: 1 }, configurable: { job: 1 } }),
			caseOf(2, { input: { a: 1 }, configurable: { job: 2 } }),
		]),
	).toBe(2);
	expect(
		threadsIn([
			caseOf(1, { input: { a: 1 } }),
			caseOf(2, { input: { a: 1 }, node: "plan" }),
		]),
	).toBe(2);
	// 1 and 2 share a thread, 2 and 3 an input: one
	expect(
		threadsIn([
			caseOf(1, { thread: "x" }),
			caseOf(2, { thread: "x", input: { q: "same" } }),
			caseOf(3, { thread: "y", input: { q: "same" } }),
			caseOf(4, { thread: "z" }),
		]),
	).toBe(2);
});

test("with no thread a run stands for itself, and an empty state joins nothing", () => {
	expect(threadsIn(nine(() => ({})))).toBe(9);
	expect(threadsIn(nine(() => ({ input: {} })))).toBe(9);
	expect(threadsIn(nine(() => ({ sourceRun: "r1" })))).toBe(1);
});

test("a case made before its thread was kept has that of its recorded run, once the records open", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-threads-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const open = () => Records.open(folder, { home, clock: () => new Date() });
	const records = open();
	const filename = join(records.project.recordsFolder, "records.sqlite");
	for (const n of [1, 2, 3]) records.cases.add(caseOf(n));
	records.close();
	const database = new Database(filename);
	for (const [name, thread] of [
		["r1", "one"],
		["r2", "one"],
		["r3", ""],
	] as const)
		database.run(
			"INSERT INTO runs (graph_id, name, thread_id, run_id, started_by, by_bench, worktree, commit_sha, status, started_at) VALUES ('app', ?, ?, ?, 'app', 0, '', '', 'success', '')",
			[name, thread, name],
		);
	database.run("ALTER TABLE cases DROP COLUMN thread_id");
	database.close();
	const again = open();
	expect(again.cases.list("t").map((each) => each.thread)).toEqual([
		"one",
		"one",
		undefined,
	]);
	expect(threadsIn(again.cases.list("t"))).toBe(2);
	again.close();
});
