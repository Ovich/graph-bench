// Purge older than (index slice #1242 §5): which recordings go (§5.1), every table's rule (§5.3), the lab closure and
// whole experiments (§5.4), the state blobs and blocks swept, activity and graph schemas kept, the file shrinking.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";

const T = (minutes: number) =>
	new Date(Date.UTC(2026, 11, 1, 0, minutes)).toISOString();

function store() {
	const home = mkdtempSync(join(tmpdir(), "gbench-purge-before-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	let now = new Date(T(0));
	const records = Records.open(folder, { home, clock: () => now });
	const path = join(records.project.recordsFolder, "records.sqlite");
	const raw = new Database(path, { strict: true });
	const at = (minutes: number) => {
		now = new Date(T(minutes));
	};
	const count = (sql: string, ...params: (string | number)[]) =>
		(raw.query(sql).get(...params) as { n: number }).n;
	return { records, raw, at, count, path };
}

const big = (tag: string) => `${tag}:${"x".repeat(20_000)}`;

function runWithState(
	records: Records,
	run: { graphId: string; name: string; runId: string },
	startedAt: string,
	shared: string,
) {
	records.runs.create({
		...run,
		threadId: `t-${run.name}`,
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt,
	});
	records.calls.add(run, {
		kind: "model",
		n: 1,
		node: "think",
		path: ["think"],
		step: 1,
		state: "ended",
		source: "live",
		context: { messages: [{ role: "user", content: big(run.name) }] },
	} as never);
	records.state.addCheckpoint(run, {
		namespace: "",
		checkpointId: `cp-${run.name}`,
		step: 1,
		next: [],
		values: { shared, own: [big(`own-${run.name}`)] },
		createdAt: startedAt,
	});
	records.state.addTaskInput(run, {
		taskId: `task-${run.name}`,
		namespace: "",
		node: "think",
		step: 1,
		input: { question: big(`in-${run.name}`) },
	});
	records.state.setTaskResult(run, {
		taskId: `task-${run.name}`,
		namespace: "",
		node: "think",
		step: 1,
		result: { answer: big(`out-${run.name}`) },
	});
	records.state.addCustomEvent(run, {
		namespace: "",
		step: 1,
		value: { kind: "progress" },
	});
}

test("purge before: ended, before-recordings and crashed recordings go; the open one and the newer ones stay (§5.1)", () => {
	const { records, raw, count } = store();
	// 1 the before-recordings row, 2 a crashed one (no end, not the newest open), 3 an ended old one, 4 an ended newer
	// one, 5 the open one
	raw.run(
		`INSERT INTO recordings (id, started_at, ended_at, before) VALUES
			(1, ?, ?, 1), (2, ?, NULL, 0), (3, ?, ?, 0), (4, ?, ?, 0), (5, ?, NULL, 0)`,
		[T(0), T(100), T(1), T(2), T(3), T(50), T(51), T(60)],
	);
	const runIn = (recording: number, name: string, startedAt: string) => {
		runWithState(
			records,
			{ graphId: "agent", name, runId: `lg-${name}` },
			startedAt,
			"shared",
		);
		raw.run("UPDATE runs SET recording = ? WHERE name = ?", [recording, name]);
	};
	runIn(1, "r0", T(0));
	runIn(2, "rc", T(1));
	runIn(3, "r1", T(2));
	runIn(4, "r2", T(50));
	runIn(5, "r3", T(60));
	// the before row ended at 100 but is compared by its last run (0); the crashed one by its last run (1)
	const selected = records.recordingsBefore(new Date(T(40)));
	expect(selected.recordingIds).toEqual([1, 2, 3]);
	expect(selected.runs.map((run) => run.name).sort()).toEqual([
		"r0",
		"r1",
		"rc",
	]);
	expect(selected.runs.find((run) => run.name === "r1")).toEqual({
		graphId: "agent",
		name: "r1",
		runId: "lg-r1",
	});
	// a cutoff past everything still leaves the open recording
	expect(records.recordingsBefore(new Date(T(999))).recordingIds).toEqual([
		1, 2, 3, 4,
	]);
	// nothing deleted by the select
	expect(count("SELECT COUNT(*) AS n FROM runs")).toBe(5);
});

test("purge before deletes every table's rows of the purged runs, the labs from them and their experiments whole; activity and graph schemas stay; blobs and blocks swept; the file shrinks (§5.3, §5.4)", () => {
	const { records, raw, at, count, path } = store();
	at(1);
	records.recordings.start();
	const purged = { graphId: "agent", name: "r1", runId: "lg-1" };
	runWithState(records, purged, T(1), "shared");
	at(2);
	records.recordings.stop();
	at(50);
	records.recordings.start();
	const kept = { graphId: "agent", name: "r2", runId: "lg-2" };
	runWithState(records, kept, T(50), "shared");
	at(51);
	records.recordings.stop();
	records.activity.add({ kind: "event", act: false, text: "a log row" });
	raw.run("INSERT INTO graph_schemas (graph_id, read_at) VALUES ('agent', ?)", [
		T(1),
	]);
	// lab-a from r1's call, lab-b built on lab-a's variant, lab-c from r2's call, lab-n new
	const labOf = (name: string, source: unknown) =>
		records.labs.create({
			name,
			source: source as never,
			folder: join(records.project.recordsFolder, "labs", name),
		});
	labOf("lab-a", {
		from: "call",
		address: "gbench://project/agent/r1/0001",
		graphId: "agent",
		node: "think",
		n: 1,
	});
	const variantOf = (name: string, lab: string) =>
		records.variants.add({
			name,
			lab,
			snapshot: "s",
			changes: [],
			request: { system: [{ type: "text", text: big(name) }] },
		});
	variantOf("va", "lab-a");
	labOf("lab-b", { from: "variant", variant: "va" });
	variantOf("vb", "lab-b");
	labOf("lab-c", {
		from: "call",
		address: "agent/r2/0001",
		graphId: "agent",
		node: "think",
		n: 1,
	});
	variantOf("vc", "lab-c");
	labOf("lab-n", { from: "new" });
	variantOf("vn", "lab-n");
	// experiment 1 used vb (purged) and vn (kept): it goes whole; experiment 2 used only vc: it stays
	raw.run(
		"INSERT INTO experiments (id, question, mandate, state, opened) VALUES (1, 'q1', '{}', 'open', ?), (2, 'q2', '{}', 'open', ?)",
		[T(1), T(1)],
	);
	raw.run(
		"INSERT INTO experiment_events (experiment, kind, by, at) VALUES (1, 'agreed', 'p', ?), (2, 'agreed', 'p', ?)",
		[T(1), T(1)],
	);
	for (const [variant, experiment] of [
		["vb", 1],
		["vn", 1],
		["vc", 2],
		["va", null],
	] as const)
		records.tries.add({
			variant,
			round: 1,
			n: 1,
			kind: "try",
			status: "answered",
			...(experiment === null ? {} : { experiment }),
		} as never);
	raw.run(
		"INSERT INTO verdicts (experiment, variant, kind, what, by, state, at) VALUES (1, 'vn', 'keep', 'w', 'p', 'filed', ?), (2, 'vc', 'keep', 'w', 'p', 'filed', ?)",
		[T(1), T(1)],
	);
	records.reads.add("va", ["system"]);
	records.reads.add("vc", ["system"]);
	raw.run("PRAGMA wal_checkpoint(TRUNCATE)");
	const sizeBefore = statSync(path).size;
	const blocksBefore = count("SELECT COUNT(*) AS n FROM blocks");
	const blobsBefore = count("SELECT COUNT(*) AS n FROM state_blobs");

	const selected = records.recordingsBefore(new Date(T(40)));
	expect(selected.labs.map((lab) => lab.name).sort()).toEqual([
		"lab-a",
		"lab-b",
	]);
	const deleted = records.deleteRecordings(selected.recordingIds);
	expect(deleted).toEqual({
		recordings: 1,
		runs: 1,
		labs: 2,
		experiments: 1,
	});

	const ofRun = (table: string, run: string) =>
		count(
			`SELECT COUNT(*) AS n FROM ${table} WHERE graph_id = 'agent' AND run_name = ?`,
			run,
		);
	for (const table of [
		"tasks",
		"checkpoints",
		"checkpoint_states",
		"task_io",
		"calls",
		"custom_events",
	]) {
		expect(ofRun(table, "r1")).toBe(0);
	}
	for (const table of [
		"checkpoint_states",
		"task_io",
		"calls",
		"custom_events",
	])
		expect(ofRun(table, "r2")).toBeGreaterThan(0);
	expect(count("SELECT COUNT(*) AS n FROM runs")).toBe(1);
	expect(count("SELECT COUNT(*) AS n FROM recordings")).toBe(1);
	expect(
		(
			raw.query("SELECT name FROM labs ORDER BY name").all() as {
				name: string;
			}[]
		).map((row) => row.name),
	).toEqual(["lab-c", "lab-n"]);
	expect(count("SELECT COUNT(*) AS n FROM variants")).toBe(2);
	expect(count("SELECT COUNT(*) AS n FROM experiments")).toBe(1);
	expect(count("SELECT COUNT(*) AS n FROM experiments WHERE id = 2")).toBe(1);
	expect(count("SELECT COUNT(*) AS n FROM experiment_events")).toBe(1);
	expect(count("SELECT COUNT(*) AS n FROM verdicts")).toBe(1);
	// vn's try under experiment 1 goes with the experiment; vc's stays
	expect(count("SELECT COUNT(*) AS n FROM tries")).toBe(1);
	expect(count("SELECT COUNT(*) AS n FROM reads")).toBe(1);
	expect(
		count("SELECT COUNT(*) AS n FROM activity WHERE text = 'a log row'"),
	).toBe(1);
	expect(count("SELECT COUNT(*) AS n FROM graph_schemas")).toBe(1);
	// r1's own blobs swept, the shared one and r2's kept; r1's blocks swept
	expect(count("SELECT COUNT(*) AS n FROM state_blobs")).toBeLessThan(
		blobsBefore,
	);
	expect(count("SELECT COUNT(*) AS n FROM blocks")).toBeLessThan(blocksBefore);
	// what stays reads back whole
	expect(records.calls.of(kept)[0]?.context).toEqual({
		messages: [{ role: "user", content: big("r2") }],
	});
	expect(records.state.checkpointsOf(kept)[0]?.values).toEqual({
		shared: "shared",
		own: [big("own-r2")],
	});
	raw.run("PRAGMA wal_checkpoint(TRUNCATE)");
	expect(statSync(path).size).toBeLessThan(sizeBefore);
});

test("purge before with nothing older deletes nothing", () => {
	const { records, at, count } = store();
	at(1);
	records.recordings.start();
	runWithState(
		records,
		{ graphId: "agent", name: "r1", runId: "lg-1" },
		T(1),
		"s",
	);
	at(2);
	records.recordings.stop();
	const selected = records.recordingsBefore(new Date(T(0)));
	expect(selected).toEqual({ recordingIds: [], runs: [], labs: [] });
	expect(records.deleteRecordings([])).toEqual({
		recordings: 0,
		runs: 0,
		labs: 0,
		experiments: 0,
	});
	expect(count("SELECT COUNT(*) AS n FROM runs")).toBe(1);
});
