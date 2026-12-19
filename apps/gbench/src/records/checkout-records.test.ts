// What is a checkout's own in the project's records: its servers, its record switch, its runs; and the schema 9 it adds
// to without a bump: filled once, the older tables left for a build that knows no checkout.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Calls } from "../calls";
import { latestRunOf, Records } from ".";
import { makeCheckoutTables } from "./checkout-records";

const clock = () => new Date("2026-12-01T00:00:00Z");
const A = "http://127.0.0.1:3001";
const B = "http://127.0.0.1:3002";

function twoCheckouts() {
	const home = mkdtempSync(join(tmpdir(), "gbench-checkouts-"));
	const [main, linked] = [join(home, "main"), join(home, "linked")];
	for (const folder of [main, linked]) mkdirSync(folder);
	const project = Records.open(main, { home, clock });
	return {
		home,
		main,
		linked,
		project,
		path: join(project.project.recordsFolder, "records.sqlite"),
		a: Records.at(project, main),
		b: Records.at(project, linked),
	};
}

const run = (name: string, worktree: string, startedAt: string) => ({
	graphId: "agent",
	name,
	threadId: "t",
	runId: name,
	startedBy: "graph-bench",
	byBench: true,
	worktree,
	commit: "c",
	startedAt,
});

test("two checkouts each attach the same graph from their own server", () => {
	const { a, b } = twoCheckouts();
	for (const [records, url] of [
		[a, A],
		[b, B],
	] as const) {
		records.servers.upsert({ url, language: "js", state: "up" });
		records.graphs.upsert({
			graphId: "agent",
			url,
			language: "js",
			state: "up",
		});
	}
	expect(a.graphs.get("agent")?.url).toBe(A);
	expect(b.graphs.get("agent")?.url).toBe(B);
	b.graphs.remove("agent");
	b.servers.remove(B);
	expect(b.servers.list()).toEqual([]);
	expect(a.servers.list().map((server) => server.url)).toEqual([A]);
	// a recorded run is the project's, whichever checkout attached its graph
	expect(b.graphs.languageOf("agent")).toBe("js");
});

test("each checkout records on its own, its runs in its own recording", () => {
	const { a, b, main, linked, project } = twoCheckouts();
	const ofA = a.recordings.start();
	const ofB = b.recordings.start();
	expect(ofB.id).not.toBe(ofA.id);
	b.recordings.stop();
	expect(a.recordings.current()?.id).toBe(ofA.id);
	expect(b.recordings.current()).toBeUndefined();
	a.runs.create({
		...run("r1", main, "2026-12-01T00:00:01Z"),
		branch: "main",
	});
	b.runs.create(run("r2", linked, "2026-12-01T00:00:02Z"));
	expect(project.runs.get({ graphId: "agent", name: "r1" })).toMatchObject({
		recording: ofA.id,
		branch: "main",
	});
	expect(
		project.runs.get({ graphId: "agent", name: "r2" })?.recording,
	).toBeUndefined();
	// an open recording of any checkout is never purged
	expect(
		project.recordingsBefore(new Date("2027-01-01")).recordingIds,
	).not.toContain(ofA.id);
});

test("@last is the caller's checkout's; with none there, the project's, its checkout said", () => {
	const { a, b, project, linked } = twoCheckouts();
	project.runs.create(run("r1", "", "2026-12-01T00:00:01Z"));
	project.runs.create(run("r2", linked, "2026-12-01T00:00:02Z"));
	// a run from before checkouts with no folder is the project's own
	expect(latestRunOf({ records: a }, "agent")?.name).toBe("r1");
	expect(latestRunOf({ records: b }, "agent")?.name).toBe("r2");
	const notes: string[] = [];
	const third = Records.at(project, join(linked, "elsewhere"));
	expect(latestRunOf({ records: third, notes }, "agent")?.name).toBe("r2");
	expect(notes).toEqual([
		`@last is agent/r2, run from ${linked}: this checkout has none`,
	]);
});

test("two checkouts' capture folders are their own, a file of one pid read in each from its start", () => {
	const { a, b } = twoCheckouts();
	expect(a.project.captureFolder).not.toBe(b.project.captureFolder);
	expect(a.project.recordsFolder).toBe(b.project.recordsFolder);
	a.captured.setFileOffset("12.jsonl", 500);
	expect(b.captured.fileOffset("12.jsonl")).toBe(0);
	expect(a.captured.fileOffset("12.jsonl")).toBe(500);
});

test("a purge covers every checkout's capture files, each read first; one that no bench uses now included", () => {
	const { a, b, project, main, linked } = twoCheckouts();
	a.runs.create(run("r1", main, "2026-12-01T00:00:01Z"));
	b.runs.create(run("r2", linked, "2026-12-01T00:00:02Z"));
	expect(project.checkouts.seen()).toEqual([main, linked]);
	// two ended processes, one in each checkout, the pids far past any live one
	for (const [records, pid] of [
		[a, 999_999_991],
		[b, 999_999_992],
	] as const) {
		mkdirSync(records.project.captureFolder, { recursive: true });
		writeFileSync(
			join(records.project.captureFolder, `${pid}.jsonl`),
			`${JSON.stringify({ t: 1, pid, type: "status", phase: "load" })}\n`,
		);
	}
	// and one a live process still writes, in the checkout the purge is not run from: this test's own
	const live = `${process.pid}.jsonl`;
	writeFileSync(join(b.project.captureFolder, live), "{}\n");
	const purge = Calls.captured.purgeAll(a);
	expect(purge.files.removed.toSorted()).toEqual([
		"999999991.jsonl",
		"999999992.jsonl",
	]);
	expect(purge.checkouts).toBe(2);
	expect(purge.files.kept).toEqual([
		{ name: live, why: `process ${process.pid} still writes it` },
	]);
	expect(readdirSync(a.project.captureFolder)).toEqual([]);
	expect(readdirSync(b.project.captureFolder)).toEqual([live]);
});

test("a schema 9 database from before: its attachments and recordings are the project folder's, filled once", () => {
	const { home, main, linked, project, path } = twoCheckouts();
	project.close();
	const raw = new Database(path);
	for (const table of ["checkout_servers", "checkout_graphs"])
		raw.run(`DROP TABLE ${table}`);
	raw.run("ALTER TABLE recordings DROP COLUMN checkout");
	raw.run("ALTER TABLE runs DROP COLUMN branch");
	raw.run(
		"INSERT INTO servers (url, language, state, since) VALUES (?, 'js', 'up', '2026')",
		[A],
	);
	raw.run(
		"INSERT INTO graphs (graph_id, url, language, state, since) VALUES ('agent', ?, 'js', 'up', '2026')",
		[A],
	);
	raw.run("INSERT INTO recordings (started_at) VALUES ('2026')");
	const rowsOf = (table: string) => raw.query(`SELECT * FROM ${table}`).all();
	const older = [rowsOf("servers"), rowsOf("graphs")];

	// read before any instance of this build opened it
	const reader = Records.read(main, { home });
	expect(reader?.graphs.get("agent")?.url).toBe(A);
	expect(Records.read(main, { home, checkout: linked })?.graphs.list()).toEqual(
		[],
	);

	const opened = Records.open(main, { home, clock });
	expect(opened.graphs.get("agent")?.url).toBe(A);
	expect(opened.recordings.current()?.id).toBe(1);
	expect(Records.at(opened, linked).graphs.list()).toEqual([]);
	expect(Records.at(opened, linked).recordings.current()).toBeUndefined();
	const filled = [rowsOf("checkout_servers"), rowsOf("checkout_graphs")];
	makeCheckoutTables(raw, main);
	opened.close();
	const again = Records.open(main, { home, clock });
	expect([rowsOf("checkout_servers"), rowsOf("checkout_graphs")]).toEqual(
		filled,
	);
	// detached since: a later open never brings it back
	again.graphs.remove("agent");
	again.close();
	const third = Records.open(main, { home, clock });
	expect(third.graphs.list()).toEqual([]);
	// what an older build of schema 9 reads stays as it was
	expect([rowsOf("servers"), rowsOf("graphs")]).toEqual(older);
	expect(raw.query("SELECT version FROM schema_version").get()).toEqual({
		version: 9,
	});
	third.close();
	raw.close();
});
