// Store parity (T128, V2-8, V4-1, V4-5): the Store view the page draws is the one `show --store` prints, read from the same
// StoreView.
import { afterEach, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
	pythonStoreGapOf,
	type StoreLine,
	type StoreOp,
	type StoreView,
} from "@graph-bench/contracts";
import { Calls } from "../calls";
import { folderWith as folderWith2, NOW } from "../calls/capture-fixture-files";
import { storeViewLines, storeViewOf } from "../compare";
import { doctor, doctorText } from "../doctor";
import { Recording } from "../recording";
import { Runs } from "../runs";
import { runStoreOf } from "../runs/run-store";
import { storeResponse } from "./read-api";
import { contextAt, folderWith, stopAll } from "./status-parity.fixture";
import { verbRoutes } from "./verb-routes";

afterEach(stopAll);

/** The page's Store view model (apps/page/src/store/store-rows.ts), loaded by its path: this package's typecheck stays
 * its own, the page's needing the DOM's. */
interface PageStore {
	storeRowsOf(view: StoreView): { kind: string }[];
	storeCountsOf(
		view: StoreView,
		rows: unknown[],
	): { changed: number; changeKinds: string; searchedOutside: number };
	opRowsOf(view: StoreView, rows: unknown[]): { op: StoreOp }[];
	opLeadOf(op: StoreOp): string;
	kindCountsOf(kinds: string[]): { kind: string; count: number }[];
	seedWordsOf(view: StoreView): string;
}

const pageStoreAt = join(
	import.meta.dir,
	"..",
	"..",
	"..",
	"page",
	"src",
	"store",
	"store-rows.ts",
);

test("T128 parity: the Store view, the CLI's show --store against the page's Store tool, read from the same StoreView", async () => {
	const ns = ["profile_writes", "u1"];
	const head = { node: "n", step: 1 } as const;
	// a nested graph's calls took seq 3 and 4: the root's numbering jumps, in both
	const view = storeViewOf(
		{
			namespaces: [ns, ["documents"]],
			items: [{ namespace: ns, key: "w-0", value: 1 }],
		},
		[
			{
				...head,
				seq: 1,
				op: "get",
				namespace: ns,
				key: "w-0",
				result: { namespace: ns, key: "w-0", value: 1 },
			},
			{ ...head, seq: 2, op: "put", namespace: ns, key: "w-0", value: 1 },
			{ ...head, seq: 5, op: "put", namespace: ns, key: "w-2", value: 2 },
			{
				...head,
				seq: 6,
				op: "search",
				namespace: ["notes"],
				result: [{ namespace: ["notes"], key: "n", value: 0 }],
				miss: true,
			},
		] as StoreLine[],
	);
	const {
		kindCountsOf,
		opLeadOf,
		opRowsOf,
		seedWordsOf,
		storeCountsOf,
		storeRowsOf,
	} = (await import(pageStoreAt)) as PageStore;
	const lines = storeViewLines(view);
	const rows = storeRowsOf(view);
	const counts = storeCountsOf(view, rows);
	// the calls and their numbers
	const cliNumbers = lines
		.filter((line) => /^ {2}\d+ n@/.test(line))
		.map((line) => {
			const [n, , op] = line.trim().split(" ");
			return `${n} ${op}`;
		});
	expect(opRowsOf(view, rows).map((each) => opLeadOf(each.op))).toEqual(
		cliNumbers,
	);
	// the changes: a write back as it was is none, in both
	// SH3-14: and counted by kind alike, new items apart from those edited
	expect(lines).toContain(`changes (${counts.changed}): ${counts.changeKinds}`);
	expect(kindCountsOf(rows.map((row) => row.kind))).not.toContainEqual(
		expect.objectContaining({ kind: "edited" }),
	);
	// the searches outside the seed
	expect(lines).toContain(
		`searched outside the seed (${counts.searchedOutside}):`,
	);
	// the seed
	expect(lines[0]).toStartWith(`seed: ${seedWordsOf(view)}`);
});

test("V2-8 parity: a recorded run's nested calls and its delete, numbered and changed alike in show --store and the Store tool", async () => {
	const made = folderWith2();
	const ns = ["profile_writes", "u1"];
	const at = (fields: object) =>
		JSON.stringify({ t: NOW - 1000, pid: 5, ...fields });
	const invoked = (entry: string, graph: string, extra: object = {}) =>
		at({
			type: "invoke",
			entry,
			root_run_id: "e1",
			graph,
			input: { userId: "u1" },
			configurable: {},
			...extra,
		});
	const store = (
		entry: string,
		seq: number,
		op: string,
		key: string,
		more: object = {},
	) =>
		at({
			type: "store",
			entry,
			node: entry === "e1" ? "intake" : "profile_written",
			step: seq,
			seq,
			op,
			namespace: ns,
			key,
			...more,
		});
	const w0 = { field: "duty", text: "Stocked shelves" };
	writeFileSync(
		made.file(5),
		`${[
			invoked("e1", "intake_js"),
			at({ type: "item", hash: "h-w0", namespace: ns, key: "w-0", value: w0 }),
			at({ type: "snapshot", entry: "e1", namespace: ns, items: ["h-w0"] }),
			store("e1", 1, "get", "w-0", {
				result: { namespace: ns, key: "w-0", value: w0 },
			}),
			store("e1", 2, "put", "w-0", { value: w0 }),
			invoked("e2", "profile_reading_js", { parentEntry: "e1" }),
			store("e2", 3, "get", "w-0", {
				result: { namespace: ns, key: "w-0", value: w0 },
			}),
			store("e2", 4, "put", "w-1", { value: { text: "a" } }),
			store("e2", 5, "put", "w-2", { value: { text: "b" } }),
			store("e2", 6, "delete", "w-1"),
			store("e1", 7, "delete", "w-0"),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(made.records, {
		...made.intake,
		keptCall: (call: Parameters<typeof Runs.keepAppRun>[2]) =>
			Runs.keepAppRun(made.records, made.folder, call, false),
		keptEntry: (invoked: Parameters<typeof Runs.keepEntry>[2]) =>
			Runs.keepEntry(made.records, made.folder, invoked),
	});
	const root = made.records.entries.get("e1");
	const row = root && made.records.runs.ofRunId(root.runId);
	const view = row && runStoreOf(made.records, row)?.view;
	if (!view) throw new Error("no recorded store");
	const { opLeadOf, opRowsOf, storeRowsOf } = (await import(
		pageStoreAt
	)) as PageStore;
	const lines = storeViewLines(view);
	const cliCalls = lines
		.filter((line) => /^ {2}\d+ \S+@\d+ /.test(line))
		.map((line) => {
			const [n, , op] = line.trim().split(" ");
			return `${n} ${op}`;
		});
	// the nested graph's calls among the root's: 1 to 7, the delete last, in both
	expect(cliCalls).toEqual([
		"1 get",
		"2 put",
		"3 get",
		"4 put",
		"5 put",
		"6 delete",
		"7 delete",
	]);
	const rows = storeRowsOf(view);
	expect(opRowsOf(view, rows).map((each) => opLeadOf(each.op))).toEqual(
		cliCalls,
	);
	// w-0, written back as it was then deleted: removed, in both
	expect(lines).toContain(
		`  remove ${JSON.stringify(ns)} "w-0" (was ${JSON.stringify(w0)})`,
	);
	expect(
		rows.find((each) => (each as { key?: string }).key === "w-0")?.kind,
	).toBe("removed");
	expect(
		rows.find((each) => (each as { key?: string }).key === "w-2")?.kind,
	).toBe("added");
});

test("V4-1 parity: a Python graph's store gap said alike by show --store, the page's store read, record's pool line and doctor", async () => {
	const context = contextAt(
		folderWith(
			'{"python_version":"3.11","graphs":{"agent_py":"./agent.py:graph"}}',
		),
	);
	const { records } = context;
	records.runs.create({
		graphId: "agent_py",
		name: "r1",
		runId: "py-run-1",
		threadId: "t",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
	});
	const gap = pythonStoreGapOf(["agent_py"]);
	const shown = await verbRoutes.show(context, {
		verb: "show",
		args: ["agent_py/r1"],
		flags: { store: true },
		folder: context.folder,
	});
	expect(shown.text).toContain(gap);
	// the page's Store tool says the view's `uncaptured`, never "No store call in this run."
	const view = (await storeResponse(records, {
		graphId: "agent_py",
		run: "r1",
	}).json()) as StoreView;
	expect(view.uncaptured).toBe(gap);
	const pooled = Recording.poolGraphsOf(records).find(
		(row) => row.graph === "agent_py",
	);
	expect(pooled?.unkept?.why).toBe(gap);
	const home = dirname(dirname(dirname(records.project.recordsFolder)));
	expect(doctorText(await doctor(context.folder, { home }))).toContain(gap);
}, 30_000);

test("V4-5 parity: the seed's counts, an item taken under a subtree among them, said alike by show --store and the page's Store facts, its list adding up to its count", async () => {
	const view = storeViewOf(
		{
			namespaces: [["profile", "u1"], ["documents"]],
			items: [
				{ namespace: ["profile", "u1"], key: "note", value: 1 },
				{ namespace: ["profile", "thread", "conv-2"], key: "offer", value: 2 },
			],
		},
		[],
	);
	const { seedWordsOf } = (await import(pageStoreAt)) as PageStore;
	const lines = storeViewLines(view);
	expect(lines[0]).toBe(`seed: ${seedWordsOf(view)}`);
	expect(seedWordsOf(view)).toBe("3 namespaces, 2 items");
	const listed = lines.slice(1, 1 + view.seedNamespaces.length);
	expect(listed).toContain('  ["profile","thread","conv-2"] 1 item');
	expect(view.seedNamespaces.reduce((sum, { size }) => sum + size, 0)).toBe(
		view.seed.length,
	);
});
