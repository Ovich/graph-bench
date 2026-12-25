// The store capture's lines into the records (store-capture §3, §3a, §4, §5; spec tests 6, 14, 15, 17d, 17e): entries
// as runs, nested ones of their own graph, the join rule, items once by hash, retention, a version server's folder, the
// pool. From fixture lines in FORMAT.md's "Store capture lines".
import { expect, test } from "bun:test";
import { appendFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { APP_RUNS_URL } from "@graph-bench/contracts";
import { Calls, type RootEnd } from "../calls";
import {
	callLines,
	clock,
	folderWith,
	NOW,
} from "../calls/capture-fixture-files";
import { CaptureIntake } from "../calls/capture-intake";
import { thisBuildsHook } from "../capture";
import { wholePool } from "../cases/pool.fixture";
import { Recording } from "../recording";
import { poolLines } from "../recording/pool-status";
import { hookErrorsText, Records, runOriginOf } from "../records";
import { storeOfRecords } from "../replay/replay-once";
import { Versions } from "../versions";
import { Runs, resumeVerb, runVerb, showVerb } from ".";
import { runStoreOf } from "./run-store";

const line = (fields: object) =>
	JSON.stringify({ t: NOW - 1000, pid: 5, ...fields });

const invoke = (entry: string, graph: string, extra: object = {}) =>
	line({
		type: "invoke",
		entry,
		root_run_id: entry,
		graph,
		input: { userId: "u1", documentId: "d1" },
		configurable: {},
		...extra,
	});

const item = (key: string, value: unknown) =>
	line({
		type: "item",
		hash: `h-${key}`,
		namespace: ["documents", "u1"],
		key,
		value,
		created_at: "2026-12-01T00:00:00.000Z",
		updated_at: "2026-12-02T00:00:00.000Z",
	});

const snapshot = (entry: string, keys: string[]) =>
	line({
		type: "snapshot",
		entry,
		namespace: ["documents", "u1"],
		items: keys.map((key) => `h-${key}`),
	});

const read = (entry: string, seq: number) =>
	line({
		type: "store",
		entry,
		node: "read",
		step: 1,
		seq,
		op: "search",
		namespace: ["documents", "u1"],
		result: [],
	});

/** A folder whose intake makes entries' runs as the instance does: any project takes the app's invocations. */
function projectWith(lines: string[], pid = 5) {
	const made = folderWith();
	writeFileSync(made.file(pid), `${lines.join("\n")}\n`);
	const intake = {
		...made.intake,
		keptCall: (call: Parameters<typeof Runs.keepAppRun>[2]) =>
			Runs.keepAppRun(made.records, made.folder, call, false),
		rootsClosed: (closings: Parameters<typeof Runs.closeEntryRuns>[1]) =>
			Runs.closeEntryRuns(made.records, closings),
		keptEntry: (invoked: Parameters<typeof Runs.keepEntry>[2]) =>
			Runs.keepEntry(made.records, made.folder, invoked),
		keptOutput: (said: Parameters<typeof Runs.keepEntryOutput>[1]) =>
			Runs.keepEntryOutput(made.records, said),
	};
	Calls.captured.readNow(made.records, intake);
	return { ...made, intake };
}

test("17d: an invocation with no model call is a run of its graph, origin app; its store calls, snapshot and outside reads kept by entry", () => {
	const { records } = projectWith([
		invoke("e1", "intake"),
		item("a", { name: "cv" }),
		snapshot("e1", ["a"]),
		read("e1", 1),
		line({
			type: "not_hermetic",
			entry: "e1",
			node: "read",
			step: 1,
			op: "get",
			namespace: ["documents", "u1"],
			key: "a",
		}),
		line({
			type: "outside_read",
			entry: "e1",
			node: "read",
			step: 1,
			kind: "http",
			host: "api.example.com",
			path: "/x",
		}),
	]);
	const run = records.runs.ofRunId("e1");
	expect(run).toMatchObject({
		graphId: "intake",
		name: "r1",
		status: "success",
	});
	expect(run && runOriginOf(run)).toBe("app");
	expect(
		records.entries.storeOps("e1").map(({ op, seq, node }) => [op, seq, node]),
	).toEqual([["search", 1, "read"]]);
	expect(
		records.entries.seedOf(records.entries.get("e1") as never).items,
	).toEqual([
		{
			namespace: ["documents", "u1"],
			key: "a",
			value: { name: "cv" },
			created_at: "2026-12-01T00:00:00.000Z",
			updated_at: "2026-12-02T00:00:00.000Z",
		},
	]);
	expect(records.entries.outsideReads("e1")).toEqual([
		{
			entry: "e1",
			node: "read",
			step: 1,
			kind: "http",
			host: "api.example.com",
			path: "/x",
		},
	]);
	expect(records.entries.get("e1")?.notHermetic).toMatchObject({
		op: "get",
		key: "a",
	});
	expect(records.poolOf("intake")[0]?.notHermetic).toBe(true);
});

test("17d: a nested invocation is its own run under its own graph, its parent linked; the calls keep their run_id, an entry's cost takes its descendants'", () => {
	const nestedCall = callLines(5, 1, NOW - 900, {
		root_run_id: "e1",
		entry: "e2",
		node: "gather",
		graph_id: "profile_reading",
	});
	const rootCall = callLines(5, 2, NOW - 800, {
		root_run_id: "e1",
		entry: "e1",
		node: "write",
		graph_id: "application",
	});
	const { records } = projectWith([
		invoke("e1", "application"),
		invoke("e2", "profile_reading", { root_run_id: "e1", parentEntry: "e1" }),
		...nestedCall,
		...rootCall,
	]);
	expect(records.runs.ofRunId("e2")).toMatchObject({
		graphId: "profile_reading",
		name: "r1",
	});
	expect(records.entries.get("e2")).toMatchObject({
		parentEntry: "e1",
		root: "e1",
		origin: "app",
	});
	// no run_id rewritten: both calls are of the root's invocation
	const all = records.captured.ofRun("e1");
	expect(all.map((call) => [call.runId, call.entry])).toEqual([
		["e1", "e2"],
		["e1", "e1"],
	]);
	expect(records.captured.ofRun("e2").map((call) => call.entry)).toEqual([
		"e2",
	]);
});

test("T97 #3: a nested entry's seed takes the root's writes up to its seq, a put in its own millisecond included", () => {
	const put = (seq: number, key: string) =>
		line({
			type: "store",
			entry: "e1",
			node: "write",
			step: 1,
			seq,
			op: "put",
			namespace: ["documents", "u1"],
			key,
			value: { key },
		});
	const { records } = projectWith([
		invoke("e1", "application"),
		item("a", { name: "cv" }),
		snapshot("e1", ["a"]),
		put(1, "before"),
		// same t as the put: by time alone it would be after
		invoke("e2", "profile_reading", {
			root_run_id: "e1",
			parentEntry: "e1",
			seq: 1,
		}),
		put(2, "after"),
	]);
	const nested = records.entries.get("e2");
	expect(nested?.rootSeq).toBe(1);
	expect(
		records.entries.seedOf(nested as never).items.map(({ key }) => key),
	).toEqual(["a", "before"]);
});

test("the join rule: a root entry of a server run is that run, never a second; a nested one in it gets its own row", () => {
	const { records, folder } = projectWith([]);
	records.runs.create({
		graphId: "intake",
		name: "r1",
		threadId: "t1",
		runId: "srv-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: folder,
		commit: "",
		startedAt: new Date(NOW - 2000).toISOString(),
	});
	for (const each of [
		invoke("e1", "intake", { run_id: "srv-1", thread: "t1" }),
		invoke("e2", "profile_reading", {
			run_id: "srv-1",
			root_run_id: "e1",
			parentEntry: "e1",
		}),
	])
		Runs.keepEntry(records, folder, JSON.parse(each));
	expect(
		records.runs.list({ graphId: "intake", limit: 9 }).map((run) => run.name),
	).toEqual(["r1"]);
	expect(records.entries.ofRun("srv-1")?.entry).toBe("e1");
	expect(records.entries.get("e1")?.origin).toBe("server");
	expect(records.runs.ofRunId("e2")?.graphId).toBe("profile_reading");
});

test("17e: an app run and a server run of one graph share the graph's row, the server's URL kept; the origin on each run", () => {
	const { records, folder } = projectWith([]);
	records.graphs.upsert({
		graphId: "intake",
		url: "http://127.0.0.1:2170",
		language: "js",
		state: "up",
	});
	records.runs.create({
		graphId: "intake",
		name: "r1",
		threadId: "t1",
		runId: "srv-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: folder,
		commit: "",
		startedAt: new Date(NOW - 2000).toISOString(),
	});
	Runs.keepEntry(records, folder, JSON.parse(invoke("e1", "intake")));
	expect(records.graphs.get("intake")?.url).toBe("http://127.0.0.1:2170");
	const runs = records.runs.list({ graphId: "intake", limit: 9 });
	expect(runs.map((run) => [run.name, runOriginOf(run)]).sort()).toEqual([
		["r1", "server"],
		["r2", "app"],
	]);
	expect(records.graphs.get("intake")?.url).not.toBe(APP_RUNS_URL);
});

test("6: the same items read by ten invocations are stored once", () => {
	const lines = [item("a", 1), item("b", 2)];
	for (let n = 1; n <= 10; n++)
		lines.push(
			invoke(`e${n}`, "intake"),
			item("a", 1),
			item("b", 2),
			snapshot(`e${n}`, ["a", "b"]),
		);
	const { records } = projectWith(lines);
	expect(records.entries.kept()).toHaveLength(10);
	expect(records.entries.itemCount()).toBe(2);
});

test("retention drops only calls attached to no run; a kept run's calls and its entries stay", () => {
	const { records, intake } = projectWith([
		invoke("e1", "intake"),
		...callLines(5, 1, NOW - 900, {
			root_run_id: "e1",
			entry: "e1",
			node: "read",
		}),
		...callLines(5, 2, NOW - 800, { run_id: "gone-run", node: "read" }),
	]);
	expect(records.captured.count()).toBe(2);
	CaptureIntake.applyRetention(records, {
		...intake,
		clock: () => new Date(NOW + 30 * 86_400_000),
	});
	expect(records.captured.ofRun("e1")).toHaveLength(1);
	expect(records.captured.count()).toBe(1);
	expect(records.entries.get("e1")).toBeDefined();
});

test("14: a version server's folder is read too, offsets by path; its replay's entry and store calls kept, no run, never in the pool", () => {
	const { records, intake } = projectWith([]);
	const versionFolder = join(records.project.captureFolder, "versions", "v2");
	mkdirSync(versionFolder, { recursive: true });
	writeFileSync(
		join(versionFolder, "5.jsonl"),
		`${[invoke("x1", "intake", { run_id: "vs-run", replay: "s1" }), read("x1", 1)].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	expect(records.entries.ofReplay("s1").map((each) => each.entry)).toEqual([
		"x1",
	]);
	expect(records.entries.storeOps("x1")).toHaveLength(1);
	expect(records.runs.ofRunId("x1")).toBeUndefined();
	expect(records.runs.ofRunId("vs-run")).toBeUndefined();
	expect(records.poolOf("intake")).toEqual([]);
	expect(records.captured.fileOffset("versions/v2/5.jsonl")).toBeGreaterThan(0);
});

test("CLI decision 10: a seeded run on a version server is kept as a run of its graph, in the pool, its seed its store; an item of a namespace held in part kept too (T94)", () => {
	const { records, intake } = projectWith([]);
	const id = "seeded-run:abc";
	Versions.writeSeedFile(records, id, {
		case: "gap",
		namespaces: [
			["documents", "u1"],
			["profile_writes", "u1"],
		],
		items: [
			{ namespace: ["documents", "u1"], key: "cv", value: { text: "cv" } },
			{ namespace: ["profile", "u1"], key: "note", value: { text: "n" } },
		],
	});
	const versionFolder = join(
		records.project.captureFolder,
		"versions",
		"original",
	);
	mkdirSync(versionFolder, { recursive: true });
	writeFileSync(
		join(versionFolder, "5.jsonl"),
		`${[invoke("s1", "intake", { run_id: "vs-run", replay: id }), read("s1", 1)].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	expect(records.entries.ofReplay(id)).toEqual([]);
	expect(records.runs.ofRunId("s1")?.graphId).toBe("intake");
	const [kept] = records.poolOf("intake");
	expect(kept?.entry).toBe("s1");
	const held = records.entries.get("s1");
	expect(held && records.entries.seedOf(held)).toMatchObject({
		namespaces: [
			["documents", "u1"],
			["profile_writes", "u1"],
		],
		items: [
			{ namespace: ["documents", "u1"], key: "cv", value: { text: "cv" } },
			{ namespace: ["profile", "u1"], key: "note", value: { text: "n" } },
		],
	});
	// T59a: read once its run is over, its seed file goes
	expect(readdirSync(Versions.storeSeedsFolderOf(records))).toEqual([]);
});

test("15: the pool counts an identical input on an identical seed once, the newest kept; the tags program runs once per entry", () => {
	const { records, folder } = projectWith([
		invoke("e1", "intake"),
		item("a", 1),
		snapshot("e1", ["a"]),
		invoke("e2", "intake"),
		snapshot("e2", ["a"]),
		invoke("e3", "intake", { input: { userId: "u2" } }),
	]);
	const counter = join(folder, "ran.txt");
	writeFileSync(
		join(folder, "case-tags.mjs"),
		`import { appendFileSync } from "node:fs";
export default ({ input, seed }) => { appendFileSync(${JSON.stringify(counter)}, "x"); return [\`user:\${input.userId}\`, \`seed:\${seed.length}\`, "not a tag"]; };`,
	);
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ tags: "./case-tags.mjs" }),
	);
	// tagged once a read brings no more of their lines; read again, nothing new runs it
	Recording.tagEntries(records, new Set(["e1", "e2", "e3"]));
	expect(Bun.file(counter).size).toBe(0);
	Recording.tagEntries(records, new Set());
	Recording.tagEntries(records, new Set(["e1", "e2", "e3"]));
	Recording.tagEntries(records, new Set());
	const pool = records.poolOf("intake");
	expect(pool.map(({ case: name, tags }) => [name, tags])).toEqual([
		["r2", ["user:u1", "seed:1"]],
		["r3", ["user:u2", "seed:0"]],
	]);
	expect(Bun.file(counter).size).toBe(2);
});

test("T47: a root is tagged once its run is over and a read after brings none of its lines; a pause inside the run settles nothing", () => {
	const { records, folder } = projectWith([
		invoke("e1", "intake"),
		item("a", 1),
		snapshot("e1", ["a"]),
	]);
	const counter = join(folder, "ran.txt");
	writeFileSync(
		join(folder, "case-tags.mjs"),
		`import { appendFileSync } from "node:fs";
export default () => { appendFileSync(${JSON.stringify(counter)}, "x"); return ["user:u1"]; };`,
	);
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ tags: "./case-tags.mjs" }),
	);
	const run = records.runs.ofRunId(
		records.entries.get("e1")?.runId ?? "",
	) as NonNullable<ReturnType<typeof records.runs.ofRunId>>;
	records.runs.update(run, { status: "running" });
	Recording.tagEntries(records, new Set(["e1"]));
	// its model call: reads with none of its lines while it runs
	Recording.tagEntries(records, new Set());
	Recording.tagEntries(records, new Set());
	expect(Bun.file(counter).size).toBe(0);
	records.runs.update(run, { status: "success" });
	// the read that sees it over may have missed its last lines: the next one tags
	Recording.tagEntries(records, new Set());
	expect(Bun.file(counter).size).toBe(0);
	Recording.tagEntries(records, new Set());
	expect(Bun.file(counter).size).toBe(1);
});

test("T67: a server run's root read before the bench records its run is still starting: its model call's pause settles nothing", () => {
	const { records, folder } = projectWith([
		JSON.stringify({
			t: Date.now(),
			pid: 5,
			type: "invoke",
			entry: "e1",
			root_run_id: "e1",
			run_id: "srv-1",
			graph: "intake",
			input: { userId: "u1" },
			configurable: {},
		}),
		item("a", 1),
		snapshot("e1", ["a"]),
	]);
	const counter = join(folder, "ran.txt");
	writeFileSync(
		join(folder, "case-tags.mjs"),
		`import { appendFileSync } from "node:fs";
export default () => { appendFileSync(${JSON.stringify(counter)}, "x"); return ["user:u1"]; };`,
	);
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ tags: "./case-tags.mjs" }),
	);
	expect(records.runs.ofRunId("srv-1")).toBeUndefined();
	Recording.tagEntries(records, new Set(["e1"]));
	// its model call: reads with none of its lines, its run not recorded yet
	Recording.tagEntries(records, new Set());
	Recording.tagEntries(records, new Set());
	expect(Bun.file(counter).size).toBe(0);
});

/** T67b: a project whose intake tags as the instance's does, its tags program saying the seed's size; `gone` its process. */
function taggingProject() {
	const { records, folder, file, intake } = projectWith([]);
	const counter = join(folder, "ran.txt");
	writeFileSync(
		join(folder, "case-tags.mjs"),
		`import { appendFileSync } from "node:fs";
export default ({ seed }) => { appendFileSync(${JSON.stringify(counter)}, "x"); return [\`seed:\${seed.length}\`]; };`,
	);
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ tags: "./case-tags.mjs" }),
	);
	const writer = { gone: false };
	const tagging = {
		...intake,
		isGone: () => writer.gone,
		touchedRoots: (
			roots: ReadonlySet<string>,
			ended: ReadonlyMap<string, RootEnd>,
		) => Recording.tagEntries(records, roots, ended),
	};
	return {
		records,
		writer,
		readNow: () => Calls.captured.readNow(records, tagging),
		append: (lines: string[]) =>
			appendFileSync(file(5), `${lines.join("\n")}\n`),
		programRuns: () => Bun.file(counter).size,
	};
}

/** A root begun by a hook that says its end, its seed's first namespace taken; long before the clock, past the 20 s
 * an older hook's root may go without its run row. */
const rootBegun = [
	invoke("e1", "intake", { run_id: "srv-1", endSaid: true }),
	item("a", 1),
	snapshot("e1", ["a"]),
];

test("T67b: a root is over when its hook says it ended: its run row 30 s late, it is tagged once, on its whole seed", () => {
	const { records, readNow, append, programRuns } = taggingProject();
	append(rootBegun);
	readNow();
	// its model call: reads with none of its lines, no run row
	readNow();
	readNow();
	expect(records.runs.ofRunId("srv-1")).toBeUndefined();
	expect(programRuns()).toBe(0);
	append([
		item("b", 2),
		line({
			type: "snapshot",
			entry: "e1",
			namespace: ["profile", "u1"],
			items: ["h-b"],
		}),
		line({ type: "root_ended", entry: "e1", root_run_id: "e1" }),
	]);
	readNow();
	readNow();
	readNow();
	expect(programRuns()).toBe(1);
	expect(records.entries.get("e1")?.tags).toEqual(["seed:2"]);
});

test("T67b: a killed process's root is tagged once at the next read, on the seed it had, said so", () => {
	const { records, writer, readNow, append, programRuns } = taggingProject();
	append(rootBegun);
	readNow();
	readNow();
	expect(programRuns()).toBe(0);
	writer.gone = true;
	readNow();
	expect(programRuns()).toBe(1);
	expect(records.entries.get("e1")?.tags).toEqual(["seed:1"]);
	readNow();
	readNow();
	expect(programRuns()).toBe(1);
	expect(
		records.activity
			.since(0, 100)
			.filter(({ text }) => text.includes("stopped before it ended"))
			.map(({ text }) => text),
	).toEqual([
		"1 case tagged on the seed it had: its server stopped before it ended",
	]);
});

test("T52: tags kept under the old tagging rule are re-tagged once on open, said once; never again on the next open", () => {
	const { records, folder } = projectWith([
		invoke("e1", "intake"),
		item("a", 1),
		snapshot("e1", ["a"]),
	]);
	const counter = join(folder, "ran.txt");
	writeFileSync(
		join(folder, "case-tags.mjs"),
		`import { appendFileSync } from "node:fs";
export default ({ seed }) => { appendFileSync(${JSON.stringify(counter)}, "x"); return [\`seed:\${seed.length}\`]; };`,
	);
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ tags: "./case-tags.mjs" }),
	);
	Recording.tagEntries(records, new Set());
	const tagged = records.entries.get("e1");
	expect(tagged?.tags).toEqual(["seed:1"]);
	// as kept by the racy rule (aa9c9f49): its hash its whole seed's, its tags computed on half of it
	records.entries.setTags("e1", ["seed:0"], tagged?.tagsHash ?? "", {
		program: tagged?.taggedBy?.program ?? "",
		rule: 1,
	});
	const openAgain = () =>
		Records.open(folder, { home: dirname(folder), clock });
	const retagEvents = (at: Records) =>
		at.activity
			.since(0, 100)
			.filter(({ text }) => text.includes("re-tagged"))
			.map(({ text }) => text);
	const opened = openAgain();
	Recording.tagEntries(opened, new Set());
	expect(opened.entries.get("e1")?.tags).toEqual(["seed:1"]);
	expect(Bun.file(counter).size).toBe(2);
	expect(retagEvents(opened)).toEqual(["1 case re-tagged: tagging rule fixed"]);
	const next = openAgain();
	Recording.tagEntries(next, new Set());
	expect(Bun.file(counter).size).toBe(2);
	expect(retagEvents(next)).toHaveLength(1);
});

test("T51: an entry is kept when its run ends, never when its invocation started a minute before", () => {
	const { records } = projectWith([
		invoke("e1", "intake"),
		item("a", 1),
		snapshot("e1", ["a"]),
	]);
	const run = records.runs.ofRunId(
		records.entries.get("e1")?.runId ?? "",
	) as NonNullable<ReturnType<typeof records.runs.ofRunId>>;
	const ended = new Date(NOW + 60_000).toISOString();
	records.runs.update(run, { endedAt: ended });
	const [kept] = records.poolOf("intake");
	expect(kept?.keptAt).toBe(ended);
	expect(kept && kept.startedAt < ended).toBe(true);
});

/** The client's capture (T101): an app store with get and put only, so no snapshot, no item; a nested graph reading. */
const clientShape = () => {
	const store = (
		entry: string,
		seq: number,
		op: "get" | "put",
		namespace: string[],
		key: string,
		result?: unknown,
	) =>
		line({
			type: "store",
			entry,
			node: "n",
			step: 1,
			seq,
			op,
			namespace,
			key,
			...(op === "get" ? { result: result ?? null } : { value: { v: 2 } }),
		});
	const cv = {
		namespace: ["documents", "person", "p1"],
		key: "cv",
		value: { text: "cv" },
	};
	return [
		invoke("e1", "application"),
		invoke("e2", "profile_reading", { parentEntry: "e1", root_run_id: "e1" }),
		store("e1", 1, "get", cv.namespace, "cv", cv),
		// written before any read: absent, as far as the call tree knew
		store("e1", 2, "put", ["offers", "p1"], "o1"),
		store("e1", 3, "get", ["offers", "p1"], "o1", {
			namespace: ["offers", "p1"],
			key: "o1",
			value: { v: 2 },
		}),
		store("e2", 4, "get", ["profile", "p1"], "note", {
			namespace: ["profile", "p1"],
			key: "note",
			value: { text: "n" },
		}),
		store("e2", 5, "get", ["profile", "p1"], "gone"),
		line({
			type: "status",
			phase: "hook_error",
			error: "the store serves no search on the namespace profile/p1",
		}),
		line({
			type: "status",
			t: NOW - 900,
			phase: "hook_error",
			hook: "source",
			where: "store put, before",
			graph: "application",
			error:
				"Error: the store serves no get on the namespace profile_writes/p1",
		}),
	];
};

test("T101: cases kept with no seed are seeded once from their recorded reads, a key written first absent; the tags see the seed", () => {
	const { records, folder } = projectWith(clientShape());
	writeFileSync(
		join(folder, "case-tags.mjs"),
		"export default ({ seed }) => ['seed:' + seed.map((item) => item.key).sort().join(',')];",
	);
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ tags: "./case-tags.mjs" }),
	);
	const root = records.entries.get("e1");
	expect(root && records.entries.seedOf(root).items).toEqual([]);
	records.saySeedsFromReadsOnce();
	const seeded = (entry: string) => {
		const held = records.entries.get(entry);
		return held ? records.entries.seedOf(held) : undefined;
	};
	expect(
		seeded("e1")
			?.items.map(({ key }) => key)
			.sort(),
	).toEqual(["cv", "note"]);
	// never listed as covered: what was read, only
	expect(seeded("e1")?.namespaces).toEqual([]);
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBe(
		"1 app case seeded from their recorded reads",
	);
	Recording.tagEntries(records, new Set());
	expect(records.entries.get("e1")?.tags).toEqual(["seed:cv,note"]);
	// once: a second call seeds nothing again
	records.saySeedsFromReadsOnce();
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBeUndefined();
});

test("T101, L-d: the hooks' errors are never silent: the hook loaded now's counted with the last one's place, graph and words in record's pool line, doctor's line with what to do, and the page's state; an older hook's folded", () => {
	const { records, folder } = projectWith(clientShape());
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({ graphs: { application: "./a.ts:graph" } }),
	);
	const said =
		"hook error ×1, last: store put, before in application: Error: the store serves no get on the namespace profile_writes/p1";
	// a hook from before L-d said neither its build nor where: an older hook's, folded
	const earlier = `hook errors: 1 before ${thisBuildsHook()}; the last: the store serves no search on the namespace profile/p1`;
	expect(poolLines(records).slice(0, 2)).toEqual([said, earlier]);
	const { now } = Recording.hookErrorsOf(records);
	expect(now && hookErrorsText(now)).toBe(said);
	// doctor's lines: what fails and what to do, then the older hook's folded
	expect(Recording.hookErrorsLines(records)).toEqual([
		`${said} · the app's calls went through untouched, but the recording misses what that step keeps: update graph-bench, and if it goes on, report this line`,
		earlier,
	]);
	expect(Recording.switchOf(records)).toMatchObject({
		hookErrors: { count: 1 },
		hookErrorsEarlier: { count: 1, before: thisBuildsHook() },
	});
	// read again, the same lines are counted once
	Calls.captured.readNow(records, {
		folder: records.project.captureFolder,
		clock,
		isGone: () => false,
	});
	expect(Recording.hookErrorsOf(records).now?.count).toBe(1);
});

test("×910: an older hook build's errors and none of the hook loaded now: no count, '<n> before <build>, none since'; one new error: ×1 with its where, counted for this build alone", () => {
	const older = (n: number) =>
		line({
			type: "status",
			t: NOW - 900 + n,
			phase: "hook_error",
			error: `Error: the store serves no get on the namespace requirement_verdicts/thread/t${n}`,
		});
	const { records } = projectWith([
		line({ type: "status", t: NOW - 950, phase: "load", hook: "0.2.3-older" }),
		older(1),
		older(2),
		older(3),
	]);
	expect(Recording.hookErrorsOf(records).now).toBeUndefined();
	const state = Recording.switchOf(records);
	expect(state.hookErrors).toBeUndefined();
	expect(state.hookErrorsEarlier).toEqual({
		count: 3,
		last: "Error: the store serves no get on the namespace requirement_verdicts/thread/t3",
		before: thisBuildsHook(),
	});
	expect(Recording.hookErrorsLines(records)).toEqual([
		`hook errors: 3 before ${thisBuildsHook()}, none since; the last: Error: the store serves no get on the namespace requirement_verdicts/thread/t3`,
	]);
	// the app restarted on this build's hook, which fails once
	writeFileSync(
		join(records.project.captureFolder, "6.jsonl"),
		`${[
			JSON.stringify({
				t: NOW - 100,
				pid: 6,
				type: "status",
				phase: "load",
				hook: thisBuildsHook(),
			}),
			JSON.stringify({
				t: NOW - 50,
				pid: 6,
				type: "status",
				phase: "hook_error",
				hook: thisBuildsHook(),
				where: "output kept",
				graph: "application",
				error: "TypeError: x",
			}),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, {
		folder: records.project.captureFolder,
		clock,
		isGone: () => false,
	});
	expect(Recording.switchOf(records).hookErrors).toEqual({
		count: 1,
		first: "output kept in application: TypeError: x",
		last: "output kept in application: TypeError: x",
	});
	expect(Recording.hookErrorsOf(records).earlier?.count).toBe(3);
});

test("T111 (review #1): a resend's store view holds its own attempt's ops alone, never the first's", () => {
	const { records } = projectWith([]);
	const attempt = (entry: string, t: number, key: string) => {
		records.entries.add({
			type: "invoke",
			t,
			pid: 5,
			entry,
			root_run_id: entry,
			graph: "intake",
			input: {},
			configurable: {},
			replay: "exp:1/r1/v2/1",
		} as Parameters<typeof records.entries.add>[0]);
		records.entries.addStoreCall({
			type: "store",
			t: t + 1,
			pid: 5,
			entry,
			node: "n",
			step: 1,
			seq: 1,
			op: "put",
			namespace: ["drafts"],
			key,
			value: 1,
		} as Parameters<typeof records.entries.addStoreCall>[0]);
	};
	attempt("first", NOW - 5000, "from-the-crash");
	attempt("resent", NOW - 1000, "from-the-resend");
	expect(
		storeOfRecords(records)("exp:1/r1/v2/1").map((op) =>
			op.op === "put" ? op.key : op.op,
		),
	).toEqual(["from-the-resend"]);
});

test("T111 R1: a namespace taken in part, then walked whole by a declaration, is whole: items unioned, its subtree kept", () => {
	const ab = ["a", "b"];
	const { records } = projectWith([
		invoke("e1", "intake"),
		...["h-1", "h-2"].map((hash) =>
			line({ type: "item", hash, namespace: ab, key: hash, value: 1 }),
		),
		// an undeclared search over ["a"] returned one item of ["a","b"]
		line({
			type: "snapshot",
			entry: "e1",
			namespace: ab,
			items: ["h-1"],
			partial: true,
		}),
		// then a touch of the declared ["a","b"] walked it whole
		line({
			type: "snapshot",
			entry: "e1",
			namespace: ab,
			items: ["h-1", "h-2"],
			subtree: true,
		}),
	]);
	const held = records.entries.get("e1");
	const seed = held && records.entries.seedOf(held);
	expect(seed?.namespaces).toEqual([ab]);
	expect(seed?.subtrees).toEqual([ab]);
	expect(seed?.items.map(({ key }) => key).sort()).toEqual(["h-1", "h-2"]);
});

test("T111: the T101 rebuild seeds a get that found nothing as absent, a nested graph's too", () => {
	const { records } = projectWith(clientShape());
	records.saySeedsFromReadsOnce();
	const [pooled] = records.poolOf("application");
	const found = wholePool(records, "application", { from: "application" });
	expect(pooled?.entry).toBe("e1");
	// the nested profile_reading's get of "gone" found nothing: the same get on replay is no miss
	expect(found.cases[0]?.seed?.absent).toContainEqual({
		namespace: ["profile", "p1"],
		key: "gone",
	});
});

test("T115: cases kept after a first read get tags; one whose lines another read took in catches up at the next read that looks", () => {
	const { records, readNow, append, programRuns } = taggingProject();
	append([
		...rootBegun,
		line({ type: "root_ended", entry: "e1", root_run_id: "e1" }),
	]);
	readNow();
	readNow();
	readNow();
	expect(records.entries.get("e1")?.tags).toEqual(["seed:1"]);
	// kept later, by the tagging reads
	append([
		invoke("e2", "intake", {
			run_id: "srv-2",
			endSaid: true,
			input: { userId: "u2" },
		}),
		snapshot("e2", ["a"]),
		line({ type: "root_ended", entry: "e2", root_run_id: "e2" }),
	]);
	readNow();
	readNow();
	expect(records.entries.get("e2")?.tags).toEqual(["seed:1"]);
	// kept by a read that tags nothing (another process's, a verb's before the intake started): caught up after
	append([
		invoke("e3", "intake", {
			run_id: "srv-3",
			endSaid: true,
			input: { userId: "u3" },
		}),
		line({ type: "root_ended", entry: "e3", root_run_id: "e3" }),
	]);
	Calls.captured.readNow(records, { folder: records.project.captureFolder });
	expect(records.entries.get("e3")?.tags).toBeUndefined();
	// the next read that looks (one bringing lines; an idle one looks once in 5 s, T19) catches it up
	append([
		invoke("e4", "intake", { run_id: "srv-4", input: { userId: "u4" } }),
	]);
	readNow();
	expect(records.entries.get("e3")?.tags).toEqual(["seed:0"]);
	// e4 still runs: left to its settled read
	expect(records.entries.get("e4")?.tags).toBeUndefined();
	expect(programRuns()).toBe(3);
});

test("T115: a not-hermetic flag only a missing seed raised goes once the rebuilt seed holds what its read found; another writer's stays", () => {
	const flag = (entry: string, namespace: string[], key: string) =>
		line({
			type: "not_hermetic",
			entry,
			node: "n",
			step: 1,
			op: "get",
			namespace,
			key,
		});
	const { records } = projectWith([
		...clientShape(),
		// e1's first read of its cv: the old hook took no seed and called it otherwise
		flag("e1", ["documents", "person", "p1"], "cv"),
		// e3: wrote its offer, then read another value: another writer
		invoke("e3", "application", { input: { userId: "u3" } }),
		line({
			type: "store",
			entry: "e3",
			node: "n",
			step: 1,
			seq: 6,
			op: "put",
			namespace: ["offers", "p3"],
			key: "o",
			value: { v: 1 },
		}),
		line({
			type: "store",
			entry: "e3",
			node: "n",
			step: 1,
			seq: 7,
			op: "get",
			namespace: ["offers", "p3"],
			key: "o",
			result: { namespace: ["offers", "p3"], key: "o", value: { v: 9 } },
		}),
		flag("e3", ["offers", "p3"], "o"),
	]);
	expect(records.entries.get("e1")?.notHermetic).toBeDefined();
	records.saySeedsFromReadsOnce();
	expect(records.entries.get("e1")?.notHermetic).toBeUndefined();
	expect(records.entries.get("e3")?.notHermetic).toMatchObject({ key: "o" });
	// record says it in words
	writeFileSync(
		join(records.project.folder, "langgraph.json"),
		JSON.stringify({ graphs: { application: "./a.ts:graph" } }),
	);
	expect(poolLines(records).join("\n")).toContain(
		"1 not hermetic (a store read found what another writer changed during the run; show <run> --store names it)",
	);
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBe(
		"1 app case seeded from their recorded reads\n1 case no longer not hermetic: its read found what the seed rebuilt from the reads holds, no other writer",
	);
});

test("T116d: the brief's pool, a line per graph with recorded cases, its not hermetic counted; graphs with none folded into one", () => {
	const { records, folder } = projectWith([
		invoke("e1", "intake"),
		item("a", { name: "cv" }),
		snapshot("e1", ["a"]),
		read("e1", 1),
		line({
			type: "not_hermetic",
			entry: "e1",
			node: "read",
			step: 1,
			op: "get",
			namespace: ["documents", "u1"],
			key: "a",
		}),
	]);
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({
			graphs: {
				intake: "./a.ts:graph",
				review: "./b.ts:graph",
				coach: "./c.ts:graph",
			},
		}),
	);
	expect(Recording.poolBriefLines(records)).toEqual([
		"pool intake: 1 recorded (1 app) · 1 not hermetic",
		"pool: no whole-graph case recorded for review, coach",
	]);
});

test("T124: a run's recorded store view holds its nested graphs' calls too, numbered as the hook numbered them", () => {
	const op = (entry: string, seq: number, key: string) =>
		line({
			type: "store",
			entry,
			node: "n",
			step: 1,
			seq,
			op: "put",
			namespace: ["profile_writes", "u1"],
			key,
			value: { key },
		});
	const { records } = projectWith([
		invoke("e1", "intake"),
		invoke("e2", "profile_reading", { parentEntry: "e1", root_run_id: "e1" }),
		op("e1", 1, "w-1"),
		op("e2", 2, "w-nested"),
		op("e1", 3, "w-3"),
	]);
	const root = records.entries.get("e1");
	const row = root && records.runs.ofRunId(root.runId);
	const view = row && runStoreOf(records, row)?.view;
	expect(view?.ops.map((each) => each.seq)).toEqual([1, 2, 3]);
	expect(view?.changes.map((change) => change.key)).toEqual([
		"w-1",
		"w-nested",
		"w-3",
	]);
	// the nested run's own view: its calls alone
	const nested = records.entries.get("e2");
	const nestedRow = nested && records.runs.ofRunId(nested.runId);
	expect(
		nestedRow &&
			runStoreOf(records, nestedRow)?.view.ops.map((each) => each.seq),
	).toEqual([2]);
});

test("T124: record's pool line names at most 8 namespaces, the rest counted with where to see them; an empty namespace is []", () => {
	const snapshotOf = (namespace: string[], items: string[] = []) =>
		line({ type: "snapshot", entry: "e1", namespace, items });
	const { records, folder } = projectWith([
		invoke("e1", "intake"),
		line({
			type: "item",
			hash: "h-root",
			namespace: [],
			key: "k",
			value: { a: 1 },
		}),
		snapshotOf([], ["h-root"]),
		...Array.from({ length: 11 }, (_, n) => snapshotOf(["ns", `u${n}`])),
	]);
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({ graphs: { intake: "./a.ts:graph" } }),
	);
	const said =
		poolLines(records).find((each) => each.includes(" store ")) ?? "";
	const named = said.slice(said.indexOf(" store ") + 7).split(" · ");
	expect(named).toHaveLength(9);
	expect(named.at(-1)).toBe("… 4 more: gbench show <run> --store");
	expect(said).not.toContain("·  1");
	// an empty namespace, alone: named []
	const alone = projectWith([
		invoke("e1", "intake"),
		line({
			type: "item",
			hash: "h-root",
			namespace: [],
			key: "k",
			value: { a: 1 },
		}),
		snapshotOf([], ["h-root"]),
	]);
	writeFileSync(
		join(alone.folder, "langgraph.json"),
		JSON.stringify({ graphs: { intake: "./a.ts:graph" } }),
	);
	expect(poolLines(alone.records).join("\n")).toContain("store [] 1");
});

test("T130: a key a nested graph wrote before its parent read it is never in the parent's seed, live or rebuilt", () => {
	const tree = (withSnapshots: boolean) => [
		invoke("e1", "intake"),
		invoke("e2", "profile_reading", { parentEntry: "e1", root_run_id: "e1" }),
		// the nested graph's put, its own item taken first: absent
		...(withSnapshots
			? [
					line({
						type: "snapshot",
						entry: "e2",
						namespace: ["profile", "u1"],
						items: [],
						partial: true,
					}),
				]
			: []),
		line({
			type: "store",
			entry: "e2",
			node: "write",
			step: 1,
			seq: 1,
			op: "put",
			namespace: ["profile", "u1"],
			key: "k",
			value: { v: 1 },
		}),
		// then the parent reads what its nested graph wrote
		line({
			type: "store",
			entry: "e1",
			node: "read",
			step: 2,
			seq: 2,
			op: "get",
			namespace: ["profile", "u1"],
			key: "k",
			result: { namespace: ["profile", "u1"], key: "k", value: { v: 1 } },
		}),
	];
	for (const withSnapshots of [true, false]) {
		const { records } = projectWith(tree(withSnapshots));
		if (!withSnapshots) records.saySeedsFromReadsOnce();
		const root = records.entries.get("e1");
		const seed = root && records.entries.seedOf(root);
		expect(seed?.items.filter(({ key }) => key === "k")).toEqual([]);
	}
});

test("T130: a plain put then get in one graph: the key is absent from the seed, rebuilt or live, and the put is a change", () => {
	for (const withSnapshots of [true, false]) {
		const { records } = projectWith([
			invoke("e1", "intake"),
			...(withSnapshots
				? [
						line({
							type: "snapshot",
							entry: "e1",
							namespace: ["profile_changes", "t1"],
							items: [],
							partial: true,
						}),
					]
				: []),
			line({
				type: "store",
				entry: "e1",
				node: "write",
				step: 1,
				seq: 3,
				op: "put",
				namespace: ["profile_changes", "t1"],
				key: "c",
				value: { v: 1 },
			}),
			line({
				type: "store",
				entry: "e1",
				node: "read",
				step: 2,
				seq: 4,
				op: "get",
				namespace: ["profile_changes", "t1"],
				key: "c",
				result: {
					namespace: ["profile_changes", "t1"],
					key: "c",
					value: { v: 1 },
				},
			}),
		]);
		if (!withSnapshots) records.saySeedsFromReadsOnce();
		const root = records.entries.get("e1");
		const row = root && records.runs.ofRunId(root.runId);
		const view = row && runStoreOf(records, row)?.view;
		expect(view?.seed.filter(({ key }) => key === "c")).toEqual([]);
		expect(view?.changes.map(({ change, key }) => `${change} ${key}`)).toEqual([
			"write c",
		]);
	}
});

test("T134: an app entry's output is its run's values, as a server run's state is; a server's own write wins; a cut output is said by show", async () => {
	const output = (entry: string, fields: object) =>
		line({
			type: "invoke_output",
			entry,
			root_run_id: "e1",
			seq: 0,
			...fields,
		});
	const { records, folder } = projectWith([
		invoke("e1", "intake"),
		invoke("e2", "profile_reading", { parentEntry: "e1", root_run_id: "e1" }),
		invoke("e3", "profile_reading", { parentEntry: "e1", root_run_id: "e1" }),
		output("e2", { output: { notes: ["profile read"] } }),
		output("e3", { outputCut: 1_200_000 }),
	]);
	const runOf = (entry: string) => {
		const held = records.entries.get(entry);
		return held && records.runs.ofRunId(held.runId);
	};
	expect(runOf("e2")?.values).toEqual({ notes: ["profile read"] });
	// a cut output sets nothing, and show says why
	expect(runOf("e3")?.values).toBeUndefined();
	const shown = await showVerb(
		{ records, folder, clock: () => new Date() } as never,
		{
			verb: "show",
			args: [`profile_reading/${runOf("e3")?.name}`],
			flags: {},
			folder,
		},
	);
	expect(shown.text).toContain("output too large to keep (1200000 bytes)");
	// values a server wrote are never replaced by the hook's
	const e2 = runOf("e2");
	if (e2) records.runs.update(e2, { values: { from: "server" } });
	Runs.keepEntryOutput(records, {
		type: "invoke_output",
		t: NOW,
		pid: 5,
		entry: "e2",
		root_run_id: "e1",
		seq: 0,
		output: { notes: ["hook"] },
	});
	expect(runOf("e2")?.values).toEqual({ from: "server" });
});

test("a graph only the app runs is refused by run and resume as that, before any price or server is asked", async () => {
	const { records, folder } = projectWith([invoke("e1", "intake")]);
	const context = { records, folder, clock: () => new Date() } as never;
	const answers = [
		await runVerb(context, {
			verb: "run",
			args: ["intake"],
			flags: { input: "{}" },
			folder,
		}),
		await resumeVerb(context, {
			verb: "resume",
			args: ["intake/r1"],
			flags: {},
			folder,
		}),
	];
	for (const answer of answers) {
		expect(answer.text).toBe(
			"intake is run by your app and no graph server serves it: gbench can't start it",
		);
		expect(answer.exit).toBe(2);
		expect(answer.next).toEqual(["gbench show intake"]);
	}
	// on a store given to it, it runs on a server the bench starts
	const seeded = await runVerb(context, {
		verb: "run",
		args: ["intake"],
		flags: { input: "{}", seed: "seed.json" },
		folder,
	});
	expect(seeded.text).not.toContain("no graph server serves it");
});

test("show of a graph only the app runs offers its newest run, never a run line that is refused", async () => {
	const { records, folder } = projectWith([invoke("e1", "intake")]);
	const context = { records, folder, clock: () => new Date() } as never;
	const forms: Record<string, string | boolean>[] = [
		{},
		{ "input-example": true },
		{ read: "schema" },
	];
	for (const flags of forms) {
		const { next, text } = await showVerb(context, {
			verb: "show",
			args: ["intake"],
			flags,
			folder,
		});
		expect(next).toEqual(["gbench show intake/r1"]);
		expect(text).not.toContain("run the line");
	}
});

test("a run of the app's is shown, and its graph, with no request sent: `app:` is no server, and a machine may be named app", async () => {
	const { records, folder } = projectWith([invoke("e1", "intake")]);
	const asked: string[] = [];
	const network = globalThis.fetch;
	globalThis.fetch = Object.assign(
		async (url: unknown) => {
			asked.push(String(url));
			throw new Error("no network here");
		},
		{ preconnect: network.preconnect },
	);
	try {
		for (const words of [["intake/r1"], ["intake"]])
			await showVerb({ records, folder, clock: () => new Date() } as never, {
				verb: "show",
				args: words,
				flags: {},
				folder,
			});
	} finally {
		globalThis.fetch = network;
	}
	expect(asked).toEqual([]);
});
