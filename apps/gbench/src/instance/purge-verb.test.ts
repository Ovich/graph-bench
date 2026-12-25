// `gbench purge` (capture-hook#D14, #D24): every graph's captured calls, one graph's, everything; what a purge removed
// does not come back from the files.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Calls } from "../calls";
import {
	callLines,
	clock,
	folderWith,
	NOW,
	runWithModelCalls,
	tagsOf,
} from "../calls/capture-fixture-files";
import { CaptureIntake } from "../calls/capture-intake";
import { Compare } from "../compare";
import { Lab } from "../lab";
import { git, scratchRepository } from "../lib/git-fixture";
import type { ComparisonSetup } from "../records";
import { setupOf } from "../records/recorded-fixture";
import { Versions } from "../versions";
import { purgeVerb } from "./purge-verb";

/** A pid no live process has (a low one such as 21 is a kernel thread on Linux, so its file is "still written"). */
const DEAD_PID = 999_999_990;

function purgeRequest(
	args: string[],
	flags: Record<string, string | boolean> = {},
) {
	return { verb: "purge" as const, args, flags, folder: "" };
}

test("purge: every graph's, one graph's, everything; what a purge removed does not come back from the files", async () => {
	const { records, intake, file, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	runWithModelCalls(records, ["think"]);
	records.graphs.upsert({
		graphId: "agent",
		url: "http://127.0.0.1:2170",
		language: "js",
		state: "up",
	});
	writeFileSync(
		file(DEAD_PID),
		`${[
			...callLines(DEAD_PID, 1, NOW - 300, tagsOf("think")),
			...callLines(
				DEAD_PID,
				2,
				NOW - 200,
				tagsOf("think", { run_id: "other-run", assistant_id: "asst-other" }),
			),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	expect(records.captured.count()).toBe(2);

	const one = await purgeVerb(context, purgeRequest(["agent"]));
	expect(one.exit).toBe(EXIT.done);
	expect(one.text).toContain("purged 1 captured call of agent");
	expect(records.captured.count()).toBe(1);
	expect(one.text).toContain("rewrote 1 capture file without their lines");
	expect(existsSync(file(DEAD_PID))).toBe(true);
	const unknown = await purgeVerb(context, purgeRequest(["nope"]));
	expect(unknown.exit).toBe(EXIT.refused);
	const both = await purgeVerb(context, purgeRequest(["agent"], { all: true }));
	expect(both.exit).toBe(EXIT.refused);

	const everyGraph = await purgeVerb(context, purgeRequest([]));
	expect(everyGraph.text).toContain("purged 1 captured call (every graph's)");
	expect(records.captured.count()).toBe(0);
	expect(everyGraph.text).toContain("removed 1 capture file");
	expect(existsSync(file(DEAD_PID))).toBe(false);
	expect(Calls.captured.readNow(records, intake)).toBe(0);

	writeFileSync(
		file(DEAD_PID + 1),
		`${callLines(DEAD_PID + 1, 1, NOW - 100, tagsOf("think")).join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	mkdirSync(join(Lab.folderOf(records.project.recordsFolder), "a-lab"), {
		recursive: true,
	});
	const judges = Compare.judgesFolder(records.project);
	mkdirSync(join(judges, "compare-1"), { recursive: true });
	writeFileSync(join(judges, "compare-1", "single-kind-1.txt"), "an output");
	// a version's: a worktree the bench made, and its logs beside it
	const versions = join(records.project.recordsFolder, "versions");
	mkdirSync(join(versions, "logs"), { recursive: true });
	mkdirSync(join(versions, "replayed"));
	writeFileSync(join(versions, "replayed", ".git"), "gitdir: elsewhere");
	const unasked = await purgeVerb(context, purgeRequest([], { all: true }));
	expect(unasked.exit).toBe(EXIT.refused);
	expect(unasked.text).toStartWith(
		"purge --all deletes every record of this project, for every checkout, and what the budget counted as spent: it is the person's to ask for, in their words",
	);
	expect(unasked.next).toEqual(["gbench purge --all --ok '<their words>'"]);
	expect(records.runs.countOf("agent")).toBe(1);
	const all = await purgeVerb(
		context,
		purgeRequest([], { all: true, ok: "delete it all" }),
	);
	expect(all.text).toContain(
		`removed ${judges}, what the judges read and wrote`,
	);
	expect(existsSync(judges)).toBe(false);
	const left = join(versions, "replayed");
	expect(all.text).toContain(
		`removed ${left} (17 B), a worktree the bench made to serve versions`,
	);
	const logs = join(versions, "logs");
	expect(all.text).toContain(`removed ${logs}, the versions' logs`);
	expect(existsSync(logs)).toBe(false);
	expect(existsSync(left)).toBe(false);
	expect(all.text).toContain("1 run, 1 captured call");
	expect(all.text).toContain("1 capture file and 1 lab folder");
	expect(existsSync(Lab.folderOf(records.project.recordsFolder))).toBe(false);
	expect(existsSync(file(DEAD_PID + 1))).toBe(false);
	expect(records.runs.countOf("agent")).toBe(0);
	expect(records.captured.count()).toBe(0);
	expect(records.graphs.get("agent")).toBeDefined();
});

test("T60: purge <graph> and every graph's leave a running server's file of today as it is; its purged calls never come back", async () => {
	const { records, intake, file, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	runWithModelCalls(records, ["think"]);
	const pid = process.pid;
	const name = `${pid}.jsonl`;
	const other = tagsOf("think", {
		run_id: "other-run",
		assistant_id: "asst-other",
	});
	const before = `${[...callLines(pid, 1, NOW - 300, tagsOf("think")), ...callLines(pid, 2, NOW - 200, other)].join("\n")}\n`;
	writeFileSync(file(pid), before);
	Calls.captured.readNow(records, intake);
	const liveLine = `1 call's raw lines stay in a running server's file of today (${file(pid)}) until retention removes it tomorrow; they're out of the records now and won't come back`;
	const ofGraph = await purgeVerb(context, purgeRequest(["agent"]));
	expect(ofGraph.text).toBe(
		[
			"purged 1 captured call of agent",
			"removed 0 capture files from the capture folder",
			liveLine,
		].join("\n"),
	);
	const everyGraph = await purgeVerb(context, purgeRequest([]));
	expect(everyGraph.text).toContain(liveLine);
	expect(everyGraph.text).not.toContain(`left ${name}`);
	expect(readFileSync(file(pid), "utf8")).toBe(before);
	expect(records.captured.count()).toBe(0);
	// read again from the file's start: neither comes back
	records.captured.setFileOffset(name, 0);
	expect(Calls.captured.readNow(records, intake)).toBe(0);
	expect(records.captured.count()).toBe(0);
	expect(records.captured.purgedOfFile(name).size).toBe(2);
});

test("T61: purge <graph> rewrites an ended process's file it keeps for other graphs' calls without the purged calls", async () => {
	const { records, intake, file, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	runWithModelCalls(records, ["think"]);
	const name = `${DEAD_PID}.jsonl`;
	writeFileSync(
		file(DEAD_PID),
		`${[
			...callLines(DEAD_PID, 1, NOW - 300, tagsOf("think")),
			...callLines(
				DEAD_PID,
				2,
				NOW - 200,
				tagsOf("think", { run_id: "other-run", assistant_id: "asst-other" }),
			),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	const purged = await purgeVerb(context, purgeRequest(["agent"]));
	expect(purged.text).toBe(
		[
			"purged 1 captured call of agent",
			"removed 0 capture files from the capture folder",
			"rewrote 1 capture file without their lines",
		].join("\n"),
	);
	expect(purged.data).toMatchObject({
		files: { kept: [], rewritten: [name], leftLive: [] },
	});
	expect(records.captured.purgedOfFile(name).size).toBe(0);
	// read again from the file's start: the other graph's call alone comes back
	records.captured.removeAll();
	records.captured.setFileOffset(name, 0);
	expect(Calls.captured.readNow(records, intake)).toBe(1);
	expect(records.captured.get(`${DEAD_PID}-2@${NOW - 200}`)).toBeDefined();
	expect(records.captured.get(`${DEAD_PID}-1@${NOW - 300}`)).toBeUndefined();
	expect(existsSync(`${file(DEAD_PID)}.purging`)).toBe(false);
});

/** Two runs of one thread (t1) and one of another (t2), a call of each captured in the process's own file. */
function threadsWithCaptures() {
	const folderOf = folderWith();
	const { records, intake, file, folder } = folderOf;
	const context = { folder, clock, authHeader: undefined, records };
	const first = runWithModelCalls(records, ["think"]);
	const later = { graphId: "agent", name: "r2" };
	records.runs.create({
		...later,
		threadId: "t1",
		runId: "lg-run-2",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt: clock().toISOString(),
	});
	records.runs.create({
		graphId: "agent",
		name: "r3",
		threadId: "t2",
		runId: "lg-run-3",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt: clock().toISOString(),
	});
	const pid = process.pid;
	writeFileSync(
		file(pid),
		`${[
			`{"t":1,"pid":${pid},"type":"status","phase":"load","cwd":"x"}`,
			...callLines(pid, 1, NOW - 300, tagsOf("think")),
			...callLines(pid, 2, NOW - 200, tagsOf("think", { run_id: "lg-run-2" })),
			...callLines(pid, 3, NOW - 100, tagsOf("think", { run_id: "lg-run-3" })),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	return { ...folderOf, context, first, pid };
}

test("purge <graph>/<run> deletes that run's captured calls and its lines in an ended process's file", async () => {
	const { records, intake, file, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	runWithModelCalls(records, ["think"]);
	writeFileSync(
		file(DEAD_PID),
		`${[
			`{"t":1,"pid":${DEAD_PID},"type":"status","phase":"load","cwd":"x"}`,
			...callLines(DEAD_PID, 1, NOW - 300, tagsOf("think")),
			...callLines(
				DEAD_PID,
				2,
				NOW - 200,
				tagsOf("think", { run_id: "lg-other" }),
			),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	const purged = await purgeVerb(context, purgeRequest(["agent/r1"]));
	expect(purged.exit).toBe(EXIT.done);
	expect(purged.text).toBe(
		"purged 1 captured call of agent/r1\nrewrote 1 capture file without their lines",
	);
	const kept = readFileSync(file(DEAD_PID), "utf8");
	expect(kept).not.toContain(`"id":"${DEAD_PID}-1"`);
	expect(kept).toContain(`"id":"${DEAD_PID}-2"`);
	expect(kept).toContain('"phase":"load"');
	// read again, the purged call does not come back, and the other is not doubled
	expect(Calls.captured.readNow(records, intake)).toBe(0);
	expect(records.captured.count()).toBe(1);
	const again = await purgeVerb(context, purgeRequest(["agent/r1"]));
	expect(again.text).toBe("nothing captured for agent/r1");
});

test("T60: purge <graph>/<run> never rewrites a running server's file of today; its purged calls never come back, the tombstone goes with the file", async () => {
	const { records, intake, file, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	runWithModelCalls(records, ["think"]);
	const pid = process.pid;
	const name = `${pid}.jsonl`;
	// another run's call still open when the purge comes: every read folds again from its start, past r1's call
	const open = callLines(
		pid,
		2,
		NOW - 400,
		tagsOf("think", { run_id: "lg-other" }),
	);
	const before = `${[...open.slice(0, -1), ...callLines(pid, 1, NOW - 300, tagsOf("think"))].join("\n")}\n`;
	writeFileSync(file(pid), before);
	Calls.captured.readNow(records, intake);
	expect(records.captured.count()).toBe(1);
	const purged = await purgeVerb(context, purgeRequest(["agent/r1"]));
	expect(purged.text).toBe(
		[
			"purged 1 captured call of agent/r1",
			`1 call's raw lines stay in a running server's file of today (${file(pid)}) until retention removes it tomorrow; they're out of the records now and won't come back`,
		].join("\n"),
	);
	expect(readFileSync(file(pid), "utf8")).toBe(before);
	expect(records.captured.count()).toBe(0);
	// the hook appends on: the open call ends, kept; r1's call stays gone, read from the settled byte or from 0
	appendFileSync(file(pid), `${open.at(-1)}\n`);
	expect(Calls.captured.readNow(records, intake)).toBe(1);
	expect(records.captured.get(`${pid}-1@${NOW - 300}`)).toBeUndefined();
	records.captured.setFileOffset(name, 0);
	expect(Calls.captured.readNow(records, intake)).toBe(0);
	expect(records.captured.count()).toBe(1);
	// the process gone and its day past, retention removes the file: its tombstone goes with it
	CaptureIntake.applyRetention(records, {
		...intake,
		clock: () => new Date(Date.now() + 30 * 86_400_000),
		isGone: () => true,
	});
	expect(existsSync(file(pid))).toBe(false);
	expect(records.captured.purgedOfFile(name).size).toBe(0);
});

test("purge <graph>/thread:<id> deletes the captured calls of every run of the thread; @last names the graph's newest run", async () => {
	const { records, context } = threadsWithCaptures();
	const thread = await purgeVerb(context, purgeRequest(["agent/thread:t1"]));
	expect(thread.text).toContain("purged 2 captured calls of agent/thread:t1");
	expect(records.captured.count()).toBe(1);
	const last = await purgeVerb(context, purgeRequest(["agent/@last"]));
	expect(last.text).toContain("purged 1 captured call of agent/");
	expect(records.captured.count()).toBe(0);
});

test("purge refuses an unknown run or thread, and a target with --all, with exit 2", async () => {
	const { context, records } = threadsWithCaptures();
	for (const target of ["agent/r9", "agent/thread:nope", "nope/r1"]) {
		const unknown = await purgeVerb(context, purgeRequest([target]));
		expect(unknown.exit).toBe(EXIT.refused);
	}
	const both = await purgeVerb(
		context,
		purgeRequest(["agent/r1"], { all: true }),
	);
	expect(both.exit).toBe(EXIT.refused);
	expect(both.text).toContain("--all takes no target");
	expect(records.captured.count()).toBe(3);
});

/** r1, two days old, captured in this process's file, a lab from its call; the bench recording since before it. */
function olderAndNewer() {
	const { records, intake, file, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	const raw = new Database(
		join(records.project.recordsFolder, "records.sqlite"),
		{ strict: true },
	);
	const day = 86_400_000;
	const old = runWithModelCalls(records, ["think"]);
	raw.run("UPDATE runs SET status = 'success', started_at = ?, ended_at = ?", [
		new Date(NOW - 3 * day).toISOString(),
		new Date(NOW - 2 * day).toISOString(),
	]);
	const pid = process.pid;
	writeFileSync(
		file(pid),
		`${callLines(pid, 1, NOW - 300, tagsOf("think")).join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	const labFolder = join(records.project.recordsFolder, "labs", "from-r1");
	mkdirSync(labFolder, { recursive: true });
	writeFileSync(join(labFolder, "system.md"), "x");
	records.labs.create({
		name: "from-r1",
		source: {
			from: "call",
			address: "agent/r1/0001",
			graphId: "agent",
			node: "think",
			n: 1,
		},
		folder: labFolder,
	});
	return { records, context, raw, file, pid, old, labFolder };
}

test("purge --older-than 1d: the files first (captured calls, lab folders), then the rows; answers PurgeOlderData", async () => {
	const { records, context, raw, file, pid, labFolder } = olderAndNewer();
	expect(records.captured.count()).toBe(1);
	const purged = await purgeVerb(
		context,
		purgeRequest([], { "older-than": "1d" }),
	);
	expect(purged.exit).toBe(EXIT.done);
	expect(purged.data).toMatchObject({
		olderThan: "1d",
		runs: 1,
		labs: 1,
		kept: 0,
		notRemoved: [],
	});
	const data = purged.data as { bytesBefore: number; bytesAfter: number };
	expect(data.bytesBefore).toBeGreaterThan(0);
	expect(purged.text).toContain("removed 1 run and 1 lab older than 1d");
	expect(purged.text).toContain(
		"the files go first, best-effort, then the rows",
	);
	expect(records.captured.count()).toBe(0);
	// this process still writes its file: left as it is (T60), said, its call never read in again
	expect(readFileSync(file(pid), "utf8")).toContain('"type":"request_body"');
	expect(purged.text).toContain(
		`1 call's raw lines stay in a running server's file of today (${file(pid)})`,
	);
	expect(existsSync(labFolder)).toBe(false);
	const left = raw.query("SELECT COUNT(*) AS n FROM runs").get() as {
		n: number;
	};
	expect(left.n).toBe(0);
});

test("purge --older-than: a run that fills a case stays, its number said", async () => {
	const { records, context } = olderAndNewer();
	records.cases.fill({
		name: "refund",
		graph: "agent",
		node: "think",
		namespace: "",
		sourceRun: "r1",
		thread: "t1",
		taskId: "t",
		step: 1,
		input: {},
		asNode: "__start__",
		configurable: {},
		startedAt: new Date(NOW).toISOString(),
		calls: 1,
	});
	const purged = await purgeVerb(
		context,
		purgeRequest([], { "older-than": "1d" }),
	);
	expect(purged.text).toBe(
		"nothing older than 1d to remove\nkept 1 run as old: it fills a case",
	);
	expect(purged.data).toMatchObject({ runs: 0, labs: 0, kept: 1 });
	expect(records.runs.countOf("agent")).toBe(1);
	expect(records.captured.count()).toBe(1);
});

test("purge --older-than: a lab folder that cannot go lands in notRemoved as {name, why}; the rows still go", async () => {
	const { records, context, raw } = olderAndNewer();
	raw.run("UPDATE labs SET folder = ?", [`bad${"\u0000"}folder`]);
	const purged = await purgeVerb(
		context,
		purgeRequest([], { "older-than": "1d" }),
	);
	const data = purged.data as { notRemoved: { name: string; why: string }[] };
	expect(data.notRemoved).toHaveLength(1);
	expect(data.notRemoved[0]?.why.length).toBeGreaterThan(0);
	expect(purged.text).toContain("left bad");
	expect(records.labs.list().length).toBe(0);
});

test("purge --older-than refuses a bad age, a target and --all, with exit 2; nothing older deletes nothing", async () => {
	const { context, raw } = olderAndNewer();
	for (const age of ["x", "0d", "1y"]) {
		const refused = await purgeVerb(
			context,
			purgeRequest([], { "older-than": age }),
		);
		expect(refused.exit).toBe(EXIT.refused);
		expect(refused.text).toContain(
			"--older-than takes <n>m|h|d|w: minutes, hours, days or weeks",
		);
		// T119: the age is the agent's to write, never picked for it
		expect(refused.next).toEqual(["fill: gbench purge --older-than <n>d"]);
	}
	for (const [args, flags] of [
		[["agent"], { "older-than": "1d" }],
		[[], { "older-than": "1d", all: true }],
	] as const) {
		const refused = await purgeVerb(
			context,
			purgeRequest([...args], { ...flags }),
		);
		expect(refused.exit).toBe(EXIT.refused);
	}
	const nothing = await purgeVerb(
		context,
		purgeRequest([], { "older-than": "1w" }),
	);
	expect(nothing.text).toContain("nothing older than 1w");
	expect(
		(raw.query("SELECT COUNT(*) AS n FROM runs").get() as { n: number }).n,
	).toBe(1);
});

test("T59b: experiments are never purged by age; purge exp:<n> removes that one alone, its files too, never a sample another holds", async () => {
	const { records, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	const experimentOf = (name: string) => {
		const setup = setupOf();
		const path = join(folder, `${name}.yaml`);
		const { n } = records.experiments.add(name, {
			...setup,
			file: { ...setup.file, path },
		});
		writeFileSync(join(folder, `${name}.report.md`), "report");
		return n;
	};
	const sample = (id: string) =>
		records.samples.add({
			id,
			caseName: "c",
			version: "v1",
			commit: "abc1234",
			nodes: [],
			sources: {},
			calls: [],
			cost: 0,
			cache: { read: 0, write: 0 },
			ms: 1,
		});
	const [first, second] = [experimentOf("first"), experimentOf("second")];
	for (const n of [first, second]) records.experiments.state(n, "ended");
	sample(`exp:${first}/c/v1/0`);
	sample(`exp:${first}/c/v1/1`);
	const held = (n: number, k: number) =>
		records.experiments.hold(n, {
			caseName: "c",
			version: "v1",
			k,
			sampleId: `exp:${first}/c/v1/${k}`,
		});
	held(first, 0);
	held(first, 1);
	held(second, 1);
	const comparison = records.comparisons.add(
		first,
		(n) => ({ experiment: first, n }) as unknown as ComparisonSetup,
	);
	const handOuts = Compare.comparisonFolder(records.project, comparison.n);
	mkdirSync(handOuts, { recursive: true });
	const seeds = Versions.storeSeedsFolderOf(records);
	mkdirSync(seeds, { recursive: true });
	const seed = join(seeds, `${encodeURIComponent(`exp:${first}/c/v1/0`)}.json`);
	writeFileSync(seed, "{}");

	const byAge = await purgeVerb(
		context,
		purgeRequest([], { "older-than": "1m" }),
	);
	expect(byAge.exit).toBe(EXIT.done);
	expect(records.experiments.list().map(({ n }) => n)).toEqual([second, first]);

	const one = await purgeVerb(context, purgeRequest([`exp:${first}`]));
	expect(one.exit).toBe(EXIT.done);
	expect(one.text).toContain(`purged exp:${first}: 1 replay, 1 comparison`);
	expect(records.experiments.list().map(({ n }) => n)).toEqual([second]);
	expect(records.samples.get(`exp:${first}/c/v1/0`)).toBeUndefined();
	expect(records.samples.get(`exp:${first}/c/v1/1`)).toBeDefined();
	expect(records.comparisons.of(first)).toEqual([]);
	for (const gone of [handOuts, seed, join(folder, "first.report.md")])
		expect(existsSync(gone)).toBe(false);
	expect(existsSync(join(folder, "second.report.md"))).toBe(true);

	const running = experimentOf("third");
	const refusedRunning = await purgeVerb(
		context,
		purgeRequest([`exp:${running}`]),
	);
	expect(refusedRunning.exit).toBe(EXIT.refused);
	expect(refusedRunning.next).toEqual(["gbench finish"]);
});

test("T73: purge --versions removes the bench's version worktrees from the person's repository, no --ok; every record stays", async () => {
	const { records } = folderWith();
	const { main } = scratchRepository();
	const context = { folder: main, clock, authHeader: undefined, records };
	runWithModelCalls(records, ["think"]);
	const worktree = join(records.project.recordsFolder, "versions", "v1");
	git(main, "worktree", "add", "-q", "--detach", worktree);
	expect(git(main, "worktree", "list")).toContain("v1");

	const purged = await purgeVerb(context, purgeRequest([], { versions: true }));
	expect(purged.exit).toBe(EXIT.done);
	expect(purged.text).toContain(
		"removed 1 version worktree from your repository",
	);
	// T114 R2: what it does since T96 #7, each worktree alone, never a prune
	expect(purged.text).toContain("never a prune of your other worktrees");
	expect(purged.text).not.toContain("then prune");
	expect(purged.text).toContain(`removed ${worktree} (`);
	expect(purged.data).toMatchObject({ worktrees: [{ path: worktree }] });
	expect(existsSync(worktree)).toBe(false);
	expect(git(main, "worktree", "list")).not.toContain("v1");
	expect(records.runs.countOf("agent")).toBe(1);

	const withTarget = await purgeVerb(
		context,
		purgeRequest(["agent"], { versions: true }),
	);
	expect(withTarget.exit).toBe(EXIT.refused);
});

test("T122: after purge --all the runs to come are kept as before; its words name the project, for every checkout, as its help does", async () => {
	const { records, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	records.recordings.start();
	const all = await purgeVerb(
		context,
		purgeRequest([], { all: true, ok: "delete it all" }),
	);
	expect(all.exit).toBe(EXIT.done);
	expect(records.recordings.current()).toBeDefined();
	expect(all.text).toContain(
		"purged every record of this project, for every checkout",
	);
});
