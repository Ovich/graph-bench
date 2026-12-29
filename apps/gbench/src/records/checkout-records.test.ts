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

test("gbench attach on a server the start probe found makes it attached on purpose, its first time kept", () => {
	const { a, b } = twoCheckouts();
	const server = { url: A, language: "js", state: "up" } as const;
	for (const records of [a, b])
		records.servers.upsert({ ...server, attachedBy: "probe" });
	const [before] = a.servers.list();
	a.servers.upsert({ ...server, attachedBy: "attach" });
	// a later check of the server says nothing of how it was attached
	a.servers.upsert(server);
	expect(a.servers.list()[0]).toMatchObject({
		attachedBy: "attach",
		attachedAt: before?.attachedAt,
	});
	expect(b.servers.list()[0]?.attachedBy).toBe("probe");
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

test("T15b: one recording for the project, the runs of every checkout in it", () => {
	const { a, b, main, linked, project } = twoCheckouts();
	const ofA = a.recordings.start();
	expect(b.recordings.current()?.id).toBe(ofA.id);
	a.runs.create({
		...run("r1", main, "2026-12-01T00:00:01Z"),
		branch: "main",
	});
	b.runs.create(run("r2", linked, "2026-12-01T00:00:02Z"));
	expect(project.runs.get({ graphId: "agent", name: "r1" })).toMatchObject({
		recording: ofA.id,
		branch: "main",
	});
	expect(project.runs.get({ graphId: "agent", name: "r2" })?.recording).toBe(
		ofA.id,
	);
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

test("T15b: every checkout's hook writes in the project's one capture folder; a purge reads it once", () => {
	const { a, b, project, main, linked } = twoCheckouts();
	expect(a.project.captureFolder).toBe(b.project.captureFolder);
	a.captured.setFileOffset("12.jsonl", 500);
	expect(b.captured.fileOffset("12.jsonl")).toBe(500);
	a.runs.create(run("r1", main, "2026-12-01T00:00:01Z"));
	b.runs.create(run("r2", linked, "2026-12-01T00:00:02Z"));
	expect(project.checkouts.seen()).toEqual([main, linked]);
	// two ended processes, the pids far past any live one, and one a live process still writes: this test's own
	mkdirSync(a.project.captureFolder, { recursive: true });
	for (const pid of [999_999_991, 999_999_992])
		writeFileSync(
			join(a.project.captureFolder, `${pid}.jsonl`),
			`${JSON.stringify({ t: 1, pid, type: "status", phase: "load" })}\n`,
		);
	const live = `${process.pid}.jsonl`;
	writeFileSync(join(a.project.captureFolder, live), "{}\n");
	const purge = Calls.captured.purgeAll(b);
	expect(purge.files.removed.toSorted()).toEqual([
		"999999991.jsonl",
		"999999992.jsonl",
	]);
	expect(purge.files.kept).toEqual([
		{ name: live, why: `process ${process.pid} still writes it` },
	]);
	expect(readdirSync(a.project.captureFolder)).toEqual([live]);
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
	raw.run("UPDATE schema_version SET version = 9");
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
	// T15b: the switch is the project's
	expect(Records.at(opened, linked).recordings.current()?.id).toBe(1);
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
	// the project's own rows stay as they were
	expect([rowsOf("servers"), rowsOf("graphs")]).toEqual(older);
	third.close();
	raw.close();
});
