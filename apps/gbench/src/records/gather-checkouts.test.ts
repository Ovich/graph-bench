// T15b: one project a repository and folder, the records earlier builds kept per checkout gathered into it once.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { carrySpend, countUnkept, spendingOf } from "../cost";
import { setCap } from "../cost/spending-cap";
import { folderHash } from "../lib/folder-hash";
import { git, scratchRepository } from "../lib/git-fixture";
import { localTimeText } from "../lib/local-time";
import { Project } from "../project";
import { Recording } from "../recording";
import { Versions } from "../versions";
import { Records, SPENT_ON_DROPPED_KEY } from ".";
import { HOME_PATH_COLUMNS, NEVER_HOME_PATHS } from "./gather-checkouts";

const clock = () => new Date("2026-12-01T00:00:00Z");

function scratchHome(scratch: string) {
	const home = join(scratch, "home");
	const benchHome = join(home, ".graph-bench");
	mkdirSync(join(benchHome, "instances"), { recursive: true });
	const homeOf = (folder: string) =>
		join(benchHome, "projects", folderHash(folder));
	return {
		benchHome,
		homeOf,
		gather: (key: string) =>
			Records.gatherCheckouts(
				key,
				{ home, clock },
				carrySpend,
				Recording.retireCaptureFolder,
				Versions.dropVersionsFolder,
			),
		open: (folder: string) => Records.open(folder, { home, clock }),
		/**
		 * A project as an earlier build left it: named by its own folder, its instance recorded (`pid` a bench still
		 * running), `dollars` spent on labs, `carried` from experiments an upgrade dropped.
		 */
		earlier(
			folder: string,
			runs: number,
			dollars: number,
			usedAt: number,
			{ pid = null as number | null, carried = 0, cap = true } = {},
		) {
			const records = Records.open(folder, { home, clock });
			if (cap) setCap(records, 100, "ok", "2026-11-01T00:00:00.000Z");
			countUnkept(records, "labs", dollars);
			if (carried) records.meta.set(SPENT_ON_DROPPED_KEY, String(carried));
			for (let n = 1; n <= runs; n++)
				records.runs.create({
					graphId: "agent",
					name: `r${n}`,
					threadId: "t",
					runId: `${folder}-${n}`,
					startedBy: "graph-bench",
					byBench: true,
					worktree: folder,
					commit: "c",
				});
			records.labs.create({
				name: "lab",
				source: {} as never,
				folder: join(homeOf(folder), "labs", "lab"),
			});
			records.close();
			// the switch and hook.json its build left in its own capture folder
			mkdirSync(join(homeOf(folder), "capture"), { recursive: true });
			for (const file of ["recording", "hook.json"])
				writeFileSync(join(homeOf(folder), "capture", file), "{}");
			writeFileSync(
				join(benchHome, "instances", `${folderHash(folder)}.json`),
				JSON.stringify({ folder, port: 1, secret: "s", pid }),
			);
			const at = new Date(usedAt);
			for (const file of readdirSync(homeOf(folder)))
				if (file.startsWith("records.sqlite"))
					utimesSync(join(homeOf(folder), file), at, at);
		},
	};
}

test("the client's home: its repository's projects gathered by git's common dir, a running earlier bench waited on, every dollar summed to the last digit, the prefix-sharing repository untouched, a second start doing nothing", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { benchHome, homeOf, gather, open, earlier } = scratchHome(scratch);
	const [drafts, two] = [worktree("draft-fixtures"), worktree("two")];
	const graph = join(main, "packages", "graph");
	// another repository whose path starts with this one's (C:\JOBAPP and C:\JOBAPP-cv-editor)
	const editor = `${main}-cv-editor`;
	mkdirSync(editor);
	git(editor, "init", "-q");
	const spends = {
		main: 1.234567890123,
		graph: 0.000012345678,
		drafts: 3.5,
		two: 0.019283746501,
		carried: 0.987654321098,
	};
	earlier(main, 1, spends.main, 1_000_000);
	earlier(graph, 2, spends.graph, 2_000_000, { carried: spends.carried });
	earlier(drafts, 4, spends.drafts, 4_000_000);
	earlier(two, 3, spends.two, 3_000_000, { pid: process.pid });
	earlier(editor, 5, 9, 5_000_000, { pid: process.pid });
	writeFileSync(
		join(
			benchHome,
			"instances",
			`${folderHash(join(main, "apps", "api"))}.json`,
		),
		JSON.stringify({
			folder: join(main, "apps", "api"),
			port: 1,
			secret: "s",
			pid: null,
		}),
	);
	const editorBytes = () =>
		readFileSync(join(homeOf(editor), "records.sqlite")).toString("base64");
	const editorBefore = editorBytes();
	// a bench of the earlier build still runs on one: nothing moves, said
	expect(gather(main)).toEqual({
		waitingOn: [{ folder: two, pid: process.pid }],
	});
	expect(existsSync(join(homeOf(main), "checkout-copies"))).toBe(false);
	writeFileSync(
		join(benchHome, "instances", `${folderHash(two)}.json`),
		JSON.stringify({ folder: two, port: 1, secret: "s", pid: null }),
	);
	const sum = Object.values(spends).reduce((total, each) => total + each, 0);
	const gathered = gather(main);
	// the latest used kept whole
	expect(gathered).toEqual({
		kept: drafts,
		dropped: [two, graph, main],
		copies: join(homeOf(main), "checkout-copies"),
	});
	expect(
		readdirSync(join(homeOf(main), "checkout-copies")).filter((name) =>
			name.endsWith(".sqlite"),
		),
	).toHaveLength(4);
	const records = open(main);
	expect(records.runs.countOf("agent")).toBe(4);
	expect(spendingOf(records)?.spent.total).toBeCloseTo(sum, 12);
	// the moved records name their own home now
	expect(records.labs.get("lab")?.folder).toBe(
		join(homeOf(main), "labs", "lab"),
	);
	records.close();
	// T56: what it did kept in the project's home, said by the first reader only
	expect(Records.takeSaidOnce(homeOf(main))).toBe(
		`records of 4 checkouts gathered into this project on ${localTimeText(clock().toISOString())}: draft-fixtures kept, two, graph, ${basename(main)} dropped (their spend since the budget was set counted on it); copies in ${join(homeOf(main), "checkout-copies")}`,
	);
	expect(Records.takeSaidOnce(homeOf(main))).toBeUndefined();
	// the checkouts' capture folders stay, retired (no switch, no hook.json); their records and instance records go
	for (const folder of [drafts, two, graph]) {
		expect(readdirSync(join(homeOf(folder), "capture"))).toEqual([]);
		expect(existsSync(join(homeOf(folder), "records.sqlite"))).toBe(false);
		expect(
			existsSync(join(benchHome, "instances", `${folderHash(folder)}.json`)),
		).toBe(false);
	}
	expect(editorBytes()).toBe(editorBefore);
	expect(
		existsSync(join(benchHome, "instances", `${folderHash(editor)}.json`)),
	).toBe(true);
	expect(gather(main)).toBeUndefined();
});

test("one checkout with records moves whole; a repository with two servers stays two", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { homeOf, gather, open, earlier } = scratchHome(scratch);
	const one = worktree("one");
	const [a, b] = ["a", "b"].map((name) => join(main, "packages", name)) as [
		string,
		string,
	];
	const oneA = join(one, "packages", "a");
	for (const folder of [a, b, oneA]) mkdirSync(folder, { recursive: true });
	earlier(oneA, 2, 1, 1_000_000);
	earlier(b, 1, 3, 1_000_000);
	expect(Records.keyOf(oneA)).toBe(a);
	expect(gather(a)).toEqual({
		kept: oneA,
		dropped: [],
		copies: join(homeOf(a), "checkout-copies"),
	});
	const records = open(a);
	expect(records.runs.countOf("agent")).toBe(2);
	expect(spendingOf(records)?.spent.total).toBe(1);
	records.close();
	// the other server's project is left whole
	expect(gather(b)).toBeUndefined();
	const other = open(b);
	expect(other.runs.countOf("agent")).toBe(1);
	other.close();
});

test("T63: a gather copies a dropped checkout's records, never its versions' worktrees and installs", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { homeOf, gather, earlier } = scratchHome(scratch);
	const two = worktree("two");
	earlier(main, 1, 1, 1_000_000);
	earlier(two, 1, 1, 2_000_000);
	mkdirSync(join(homeOf(main), "versions", "replayed", "node_modules"), {
		recursive: true,
	});
	writeFileSync(
		join(homeOf(main), "versions", "replayed", "node_modules", "big.js"),
		"x",
	);
	mkdirSync(join(homeOf(main), "labs", "lab"), { recursive: true });
	expect(gather(main)).toMatchObject({ kept: two, dropped: [main] });
	const copies = join(homeOf(main), "checkout-copies");
	const copy = readdirSync(copies).find((name) => !name.endsWith(".sqlite"));
	expect(copy).toBeDefined();
	expect(existsSync(join(copies, copy ?? "", "labs"))).toBe(true);
	expect(existsSync(join(copies, copy ?? "", "versions"))).toBe(false);
	expect(existsSync(join(homeOf(main), "versions", "replayed"))).toBe(false);
});

test("T63: the homes a person loses nothing with go at a start, said once; one with a run, spend, a capture or a live bench stays", () => {
	const { scratch, main } = scratchRepository();
	const { benchHome, homeOf, earlier } = scratchHome(scratch);
	const home = join(scratch, "home");
	const folders = ["empty", "ran", "spent", "captured", "live", "bare"].map(
		(name) => join(scratch, name),
	) as [string, string, string, string, string, string];
	const [empty, ran, spent, captured, live, bare] = folders;
	for (const folder of folders) mkdirSync(folder);
	const instance = (folder: string, pid: number | null) =>
		writeFileSync(
			join(benchHome, "instances", `${folderHash(folder)}.json`),
			JSON.stringify({ folder, port: 1, secret: "s", pid }),
		);
	for (const folder of [empty, captured, live]) {
		Records.open(folder, { home, clock }).close();
		instance(folder, folder === live ? process.pid : null);
	}
	earlier(ran, 1, 0, 1_000_000);
	const spending = Records.open(spent, { home, clock });
	setCap(spending, 5, "ok", "2026-11-01T00:00:00.000Z");
	spending.close();
	instance(spent, null);
	mkdirSync(join(homeOf(captured), "capture"), { recursive: true });
	writeFileSync(join(homeOf(captured), "capture", "12.2026-12-01.jsonl"), "{}");
	// an instance record whose home was never made
	instance(bare, null);
	const removed = Records.dropEmptyHomes(
		main,
		{ home },
		Versions.dropVersionsFolder,
	);
	expect(removed.sort()).toEqual([`bare (${bare})`, `empty (${empty})`]);
	for (const folder of [empty, bare]) {
		expect(existsSync(homeOf(folder))).toBe(false);
		expect(
			existsSync(join(benchHome, "instances", `${folderHash(folder)}.json`)),
		).toBe(false);
	}
	for (const folder of [ran, spent, captured, live])
		expect(existsSync(homeOf(folder))).toBe(true);
	expect(Records.takeSaidOnce(homeOf(main))).toMatch(
		/^removed 2 empty project homes at the bench's start \(no run, experiment, lab, spend or capture\): /,
	);
	expect(
		Records.dropEmptyHomes(main, { home }, Versions.dropVersionsFolder),
	).toEqual([]);
	expect(Records.takeSaidOnce(homeOf(main))).toBeUndefined();
});

test("T63: a home holding only the bench's bookkeeping (activity, graphs, servers, meta rows) is empty: removed at a start, said once", () => {
	const { scratch, main } = scratchRepository();
	const { benchHome, homeOf } = scratchHome(scratch);
	const home = join(scratch, "home");
	const kept = join(scratch, "bookkept");
	mkdirSync(kept);
	Records.open(kept, { home, clock }).close();
	const database = new Database(join(homeOf(kept), "records.sqlite"));
	const tables = database
		.query<{ name: string }, []>(
			"SELECT name FROM sqlite_master WHERE type = 'table'",
		)
		.all()
		.map(({ name }) => name);
	const at = "2026-12-01T00:00:00Z";
	for (let seq = 1; seq <= 16; seq++)
		database.run(
			"INSERT INTO activity (at, kind, act, text) VALUES (?, 'attach', 0, 'attached')",
			[at],
		);
	database.run(
		"INSERT INTO servers (url, language, state, since) VALUES ('http://localhost:2024', 'js', 'up', ?)",
		[at],
	);
	database.run(
		tables.includes("checkout_graphs")
			? "INSERT INTO checkout_graphs (checkout, graph_id, url, language, state, since) VALUES (?, 'agent', 'http://localhost:2024', 'js', 'up', ?)"
			: "INSERT INTO graphs (graph_id, url, language, state, since) VALUES (?, 'http://localhost:2024', 'js', 'up', ?)",
		tables.includes("checkout_graphs") ? [kept, at] : ["agent", at],
	);
	database.run(
		"INSERT OR REPLACE INTO meta (key, value) VALUES ('used:somewhere', ?)",
		[at],
	);
	database.close();
	writeFileSync(
		join(benchHome, "instances", `${folderHash(kept)}.json`),
		JSON.stringify({ folder: kept, port: 1, secret: "s", pid: null }),
	);
	expect(
		Records.dropEmptyHomes(main, { home }, Versions.dropVersionsFolder),
	).toEqual([`bookkept (${kept})`]);
	expect(existsSync(homeOf(kept))).toBe(false);
	expect(Records.takeSaidOnce(homeOf(main))).toBe(
		`removed 1 empty project home at the bench's start (no run, experiment, lab, spend or capture): bookkept (${kept})`,
	);
});

test("T66: an empty home with no instance record is named by the folder its records name, its hash only where none does", () => {
	const { scratch, main } = scratchRepository();
	const { benchHome, homeOf } = scratchHome(scratch);
	const home = join(scratch, "home");
	const named = join(scratch, "named");
	mkdirSync(named);
	Records.open(named, { home, clock }).close();
	const database = new Database(join(homeOf(named), "records.sqlite"));
	database.run(
		"INSERT INTO checkout_graphs (checkout, graph_id, url, language, state, since) VALUES (?, 'agent', 'http://localhost:2024', 'js', 'up', ?)",
		[named, "2026-12-01T00:00:00Z"],
	);
	database.close();
	const unnamed = join(scratch, "unnamed");
	mkdirSync(unnamed);
	Records.open(unnamed, { home, clock }).close();
	for (const folder of [named, unnamed])
		expect(
			existsSync(join(benchHome, "instances", `${folderHash(folder)}.json`)),
		).toBe(false);
	expect(
		Records.dropEmptyHomes(main, { home }, Versions.dropVersionsFolder).sort(),
	).toEqual([`named (${named})`, folderHash(unnamed)].sort());
	expect(existsSync(homeOf(named))).toBe(false);
	// D4-10: the banner names those it can, and counts the others, never an internal hash
	const said = Records.takeSaidOnce(homeOf(main));
	expect(said).toBe(
		`removed 2 empty project homes at the bench's start (no run, experiment, lab, spend or capture): named (${named}) and 1 whose folder no record names`,
	);
	expect(said).not.toContain(folderHash(unnamed));
});

test("T68, the round-from-zero fork: a gbench.json added beside the server keeps the repository's project, and the home an earlier build forked for it folds back, spend carried, one instance", () => {
	const { scratch, main } = scratchRepository();
	const { benchHome, homeOf, gather, open, earlier } = scratchHome(scratch);
	const server = join(main, "packages", "graph");
	writeFileSync(
		join(server, "langgraph.json"),
		JSON.stringify({ graphs: { soft_skills: "./src/graph.ts:graph" } }),
	);
	const keyFrom = (from: string) =>
		Records.keyOf(Project.opened(from, () => false).folder);
	// budget 3 set with the person's words, on the repository's project
	expect(keyFrom(server)).toBe(main);
	const before = open(main);
	setCap(before, 3, "30$", "2026-11-01T00:00:00.000Z");
	before.close();
	writeFileSync(join(server, "gbench.json"), '{ "tags": "./case-tags.mjs" }');
	for (const from of [main, server]) expect(keyFrom(from)).toBe(main);
	const same = open(main);
	expect(spendingOf(same)?.cap.dollars).toBe(3);
	same.close();
	// the gbench.json is read from the server's folder, the project's root unchanged
	expect(Versions.placeOf(main)).toMatchObject({
		folder: server,
		config: { tags: "./case-tags.mjs" },
	});
	// what an earlier build forked: the server's own home, its instance recorded, the cap set again and spent on
	earlier(main, 0, 0, 1_000_000);
	earlier(server, 2, 0.54, 2_000_000);
	expect(gather(main)).toMatchObject({ kept: server, dropped: [main] });
	const folded = open(main);
	expect(folded.runs.countOf("agent")).toBe(2);
	expect(spendingOf(folded)?.spent.total).toBeCloseTo(0.54, 12);
	folded.close();
	expect(readdirSync(join(benchHome, "instances"))).toEqual([
		`${folderHash(main)}.json`,
	]);
	expect(readdirSync(join(homeOf(server), "capture"))).toEqual([]);
	expect(gather(main)).toBeUndefined();
});

test("T92: a key holding only a cap and spend is copied and dropped, its spend carried, never renamed over", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { homeOf, gather, open, earlier } = scratchHome(scratch);
	const two = worktree("two");
	const own = open(main);
	setCap(own, 7, "mine", "2026-11-01T00:00:00.000Z");
	countUnkept(own, "labs", 1.5);
	own.close();
	utimesSync(
		join(homeOf(main), "records.sqlite"),
		new Date(1_000_000),
		new Date(1_000_000),
	);
	earlier(two, 1, 2, 2_000_000, { cap: false });
	expect(gather(main)).toMatchObject({ kept: two, dropped: [main] });
	const records = open(main);
	expect(spendingOf(records)?.cap).toMatchObject({ dollars: 7, ok: "mine" });
	expect(spendingOf(records)?.spent.total).toBe(1.5);
	expect(records.runs.countOf("agent")).toBe(1);
	records.close();
	expect(
		readdirSync(join(homeOf(main), "checkout-copies")).filter((name) =>
			name.endsWith(".sqlite"),
		),
	).toHaveLength(2);
});

test("T92: the cap settled before any spend is carried: a dropped one with none, before one with a cap, counted", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { gather, open, earlier } = scratchHome(scratch);
	const [a, b] = [worktree("a"), worktree("b")];
	earlier(main, 1, 0, 3_000_000, { cap: false });
	earlier(a, 1, 0, 2_000_000, { cap: false, carried: 0.25 });
	earlier(b, 1, 1, 1_000_000);
	expect(gather(main)).toMatchObject({ kept: main, dropped: [a, b] });
	const records = open(main);
	expect(spendingOf(records)?.spent.total).toBe(1.25);
	records.close();
});

test("T92: a gather failing partway ends at the next start, every dollar counted once, paths repaired; another start meanwhile deletes nothing", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { benchHome, homeOf, open, earlier } = scratchHome(scratch);
	const home = join(scratch, "home");
	const [two, three] = [worktree("two"), worktree("three")];
	earlier(two, 1, 2, 2_000_000);
	earlier(three, 1, 0.5, 1_000_000);
	const gatherWith = (dropVersionsFolder: (folder: string) => number) =>
		Records.gatherCheckouts(
			main,
			{ home, clock },
			carrySpend,
			Recording.retireCaptureFolder,
			dropVersionsFolder,
		);
	expect(() =>
		gatherWith(() => {
			throw new Error("EBUSY");
		}),
	).toThrow("EBUSY");
	// another project's start, mid-gather: the key's copies and the homes not moved yet stay
	expect(
		Records.dropEmptyHomes(
			join(scratch, "other"),
			{ home },
			Versions.dropVersionsFolder,
		),
	).toEqual([]);
	expect(existsSync(join(homeOf(main), "checkout-copies"))).toBe(true);
	expect(gatherWith(Versions.dropVersionsFolder)).toMatchObject({
		kept: two,
		dropped: [three],
	});
	const records = open(main);
	expect(spendingOf(records)?.spent.total).toBe(2.5);
	expect(records.labs.get("lab")?.folder).toBe(
		join(homeOf(main), "labs", "lab"),
	);
	expect(records.meta.get("gather_journal")).toBeUndefined();
	records.close();
	expect(readdirSync(join(benchHome, "instances"))).toEqual([]);
	expect(gatherWith(Versions.dropVersionsFolder)).toBeUndefined();
});

test("T92: a home holding only a copy (an upgrade's, a gather's) stays at a start", () => {
	const { scratch, main } = scratchRepository();
	const { homeOf } = scratchHome(scratch);
	const home = join(scratch, "home");
	const [upgraded, gathered] = ["upgraded", "gathered"].map((name) =>
		join(scratch, name),
	) as [string, string];
	for (const folder of [upgraded, gathered]) {
		mkdirSync(folder);
		Records.open(folder, { home, clock }).close();
	}
	writeFileSync(join(homeOf(upgraded), "records-schema9.sqlite"), "x");
	mkdirSync(join(homeOf(gathered), "checkout-copies"));
	expect(
		Records.dropEmptyHomes(main, { home }, Versions.dropVersionsFolder),
	).toEqual([]);
});

test("T92: the dropped key's capture marks (offsets, purged calls) taken by the kept records in place of theirs", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { gather, open, earlier } = scratchHome(scratch);
	const two = worktree("two");
	earlier(main, 1, 0, 1_000_000);
	earlier(two, 1, 0, 2_000_000);
	const marks = (folder: string, entries: [string, string][]) => {
		const records = open(folder);
		for (const [name, value] of entries) records.meta.set(name, value);
		records.close();
	};
	marks(main, [
		["capture_offset:12.jsonl", "100"],
		["capture_purged:12.jsonl", '["call-1"]'],
	]);
	marks(two, [["capture_offset:99.jsonl", "7"]]);
	for (const folder of [main, two]) {
		const at = new Date(folder === two ? 2_000_000 : 1_000_000);
		utimesSync(
			join(scratchHome(scratch).homeOf(folder), "records.sqlite"),
			at,
			at,
		);
	}
	expect(gather(main)).toMatchObject({ kept: two, dropped: [main] });
	const records = open(main);
	expect(records.meta.get("capture_offset:12.jsonl")).toBe("100");
	expect(records.meta.get("capture_purged:12.jsonl")).toBe('["call-1"]');
	expect(records.meta.get("capture_offset:99.jsonl")).toBeUndefined();
	records.close();
});

test("T92: last used reads the log too; a folder the key's home already has set aside in its copy (Bun's rename throws over one on Windows)", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { homeOf, gather, earlier } = scratchHome(scratch);
	const [two, three] = [worktree("two"), worktree("three")];
	earlier(two, 1, 0, 2_000_000);
	earlier(three, 1, 0, 3_000_000);
	// two's last writes still in its log, newer than three's database
	const database = new Database(join(homeOf(two), "records.sqlite"));
	database.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0");
	database.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('late', '1')");
	const log = readFileSync(join(homeOf(two), "records.sqlite-wal"));
	database.close();
	writeFileSync(join(homeOf(two), "records.sqlite-wal"), log);
	utimesSync(
		join(homeOf(two), "records.sqlite"),
		new Date(2_000_000),
		new Date(2_000_000),
	);
	utimesSync(
		join(homeOf(two), "records.sqlite-wal"),
		new Date(4_000_000),
		new Date(4_000_000),
	);
	for (const folder of [main, two])
		mkdirSync(join(homeOf(folder), "labs", folder === two ? "lab" : "left"), {
			recursive: true,
		});
	expect(gather(main)).toMatchObject({ kept: two, dropped: [three] });
	const copies = join(homeOf(main), "checkout-copies");
	expect(
		readdirSync(copies).some((name) =>
			existsSync(join(copies, name, "labs", "left")),
		),
	).toBe(true);
});

test("T109: a gather failing at each step after the kept records moved to the key's home, resumed: the key's runs and spend intact, counted once", () => {
	for (const failingCall of [1, 2]) {
		const { scratch, main, worktree } = scratchRepository();
		const { benchHome, homeOf, open, earlier } = scratchHome(scratch);
		const home = join(scratch, "home");
		const [two, three] = [worktree("two"), worktree("three")];
		earlier(main, 1, 1, 1_000_000);
		earlier(two, 3, 2, 3_000_000);
		earlier(three, 1, 0.5, 2_000_000);
		let calls = 0;
		const gatherWith = (retire: (folder: string) => void) =>
			Records.gatherCheckouts(
				main,
				{ home, clock },
				carrySpend,
				retire,
				Versions.dropVersionsFolder,
			);
		// the step after the move: each capture folder retired, the n-th one failing
		expect(() =>
			gatherWith((folder) => {
				if (++calls === failingCall) throw new Error("EBUSY");
				Recording.retireCaptureFolder(folder);
			}),
		).toThrow("EBUSY");
		expect(gatherWith(Recording.retireCaptureFolder)).toMatchObject({
			kept: two,
			dropped: [three, main],
		});
		const records = open(main);
		expect([failingCall, records.runs.countOf("agent")]).toEqual([
			failingCall,
			3,
		]);
		expect(spendingOf(records)?.spent.total).toBe(3.5);
		expect(records.labs.get("lab")?.folder).toBe(
			join(homeOf(main), "labs", "lab"),
		);
		expect(records.meta.get("gather_journal")).toBeUndefined();
		records.close();
		expect(existsSync(join(homeOf(two), "records.sqlite"))).toBe(false);
		// the key's own instance record alone
		expect(readdirSync(join(benchHome, "instances"))).toEqual([
			`${folderHash(main)}.json`,
		]);
		expect(gatherWith(Recording.retireCaptureFolder)).toBeUndefined();
	}
});

test("T109: kept and key both holding a judges' folder: the gather completes, the key's set aside in its copy, the kept one's at the key's", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { benchHome, homeOf, gather, open, earlier } = scratchHome(scratch);
	const two = worktree("two");
	earlier(main, 1, 1, 1_000_000);
	earlier(two, 3, 2, 2_000_000);
	const judgesOf = (folder: string) =>
		join(benchHome, "judges", folderHash(folder));
	for (const folder of [main, two]) {
		mkdirSync(judgesOf(folder), { recursive: true });
		writeFileSync(join(judgesOf(folder), "judge.json"), basename(folder));
	}
	expect(gather(main)).toMatchObject({ kept: two, dropped: [main] });
	const records = open(main);
	expect(records.runs.countOf("agent")).toBe(3);
	expect(spendingOf(records)?.spent.total).toBe(3);
	records.close();
	expect(readFileSync(join(judgesOf(main), "judge.json"), "utf8")).toBe("two");
	expect(existsSync(judgesOf(two))).toBe(false);
	const copies = join(homeOf(main), "checkout-copies");
	expect(
		readdirSync(copies).some(
			(name) =>
				existsSync(join(copies, name, "judges", "judge.json")) &&
				readFileSync(join(copies, name, "judges", "judge.json"), "utf8") ===
					basename(main),
		),
	).toBe(true);
	expect(gather(main)).toBeUndefined();
});

test("V4-12: a dropped checkout's judges' folder is set aside in its copy, as T109 sets the key's aside; none left under its old hash", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { benchHome, homeOf, gather, earlier } = scratchHome(scratch);
	const two = worktree("two");
	const three = worktree("three");
	earlier(main, 1, 1, 3_000_000);
	earlier(two, 3, 2, 2_000_000);
	earlier(three, 2, 1, 1_000_000);
	const judgesOf = (folder: string) =>
		join(benchHome, "judges", folderHash(folder));
	mkdirSync(judgesOf(three), { recursive: true });
	writeFileSync(join(judgesOf(three), "judge.json"), "three");
	expect(gather(main)).toMatchObject({ kept: main });
	expect(existsSync(judgesOf(three))).toBe(false);
	const copies = join(homeOf(main), "checkout-copies");
	expect(
		readdirSync(copies).filter(
			(name) =>
				existsSync(join(copies, name, "judges", "judge.json")) &&
				readFileSync(join(copies, name, "judges", "judge.json"), "utf8") ===
					"three",
		),
	).toEqual([`three-${folderHash(three).slice(0, 8)}`]);
	expect(gather(main)).toBeUndefined();
});

test("T114 L4: a gather renames the bench's own path columns only: a captured value naming the old home keeps it", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { homeOf, gather, open, earlier } = scratchHome(scratch);
	const one = worktree("one");
	earlier(one, 1, 1, 1_000_000);
	const oldLab = join(homeOf(one), "labs", "lab");
	const captured = JSON.stringify({ note: `the app read ${oldLab}` });
	const database = new Database(join(homeOf(one), "records.sqlite"));
	database.run("UPDATE runs SET input = ?", [captured]);
	database.close();
	expect(gather(main)).toMatchObject({ kept: one });
	const records = open(main);
	expect(records.labs.get("lab")?.folder).toBe(
		join(homeOf(main), "labs", "lab"),
	);
	records.close();
	const moved = new Database(join(homeOf(main), "records.sqlite"));
	expect(
		moved.query<{ input: string }, []>("SELECT input FROM runs").get()?.input,
	).toBe(captured);
	moved.close();
});

test("T114 L4: every column named for a path is listed as the home's or never the home's, and every listed one exists", () => {
	const { scratch, main } = scratchRepository();
	const { homeOf, open } = scratchHome(scratch);
	open(main).close();
	const database = new Database(join(homeOf(main), "records.sqlite"));
	const columns = database
		.query<{ name: string }, []>(
			"SELECT name FROM sqlite_master WHERE type = 'table'",
		)
		.all()
		.flatMap(({ name: table }) =>
			database
				.query<{ name: string }, []>(`PRAGMA table_info("${table}")`)
				.all()
				.map(({ name }) => `${table}.${name}`),
		);
	database.close();
	const listed = (by: Readonly<Record<string, readonly string[]>>) =>
		Object.entries(by).flatMap(([table, names]) =>
			names.map((name) => `${table}.${name}`),
		);
	const named = [...listed(HOME_PATH_COLUMNS), ...listed(NEVER_HOME_PATHS)];
	const PATH_WORDS = /(^|_)(folder|worktree|paths?|file|log|dir|root)(_|$)/;
	const unlisted = columns.filter(
		(column) =>
			PATH_WORDS.test(column.split(".")[1] ?? "") && !named.includes(column),
	);
	// a new column holding a path: add it to HOME_PATH_COLUMNS when the bench writes its home there, else NEVER_HOME_PATHS
	expect(unlisted).toEqual([]);
	expect(named.filter((column) => !columns.includes(column))).toEqual([]);
});
