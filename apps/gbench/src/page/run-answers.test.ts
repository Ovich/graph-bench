// A run's own answers, and its graph's list: what is priced where, and its store as `show --store` reads it.
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import type { StoreView } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { folderWith } from "../calls/capture-fixture-files";
import { stateOf } from "../instance/polled-state.fixture";
import { Runs } from "../runs";
import { runDetailResponse, runsResponse, storeResponse } from "./run-answers";

test("a graph's runs list prices a settled run and leaves a running run's price to its own answer (field-019#D19); the poll prices none (recording#D7)", async () => {
	const { records } = folderWith();
	const create = (name: string, status: "running" | "success") =>
		records.runs.create({
			graphId: "agent",
			name,
			threadId: `t-${name}`,
			runId: `run-${name}`,
			startedBy: "bench",
			byBench: true,
			worktree: "",
			commit: "",
			status,
		});
	create("r1", "success");
	create("r2", "running");
	const polled = stateOf({
		records,
		discovery: { assistantOf: () => undefined },
		instance: { port: 0, startedAt: "", version: "" },
	}).runs;
	expect(polled.every((run) => !("cost" in run))).toBe(true);
	const listed = (await runsResponse(
		records,
		new URL("http://bench/api/runs?graph=agent"),
	).json()) as { name: string }[];
	const byName = (name: string) => listed.find((run) => run.name === name);
	expect(byName("r1")).toHaveProperty("readShare");
	expect(byName("r2")).not.toHaveProperty("cost");
	expect(byName("r2")).not.toHaveProperty("readShare");
	const own = (await runDetailResponse(records, "agent", "r2").json()) as {
		cost: unknown;
		readShare: unknown;
	};
	expect(own).toHaveProperty("cost");
	expect(own).toHaveProperty("readShare");
});

test("a run's store answers as show --store reads it: its seed, its writes against it; a run without store calls an empty view, so the page's read never fails; only an unknown run is a 404 (store-capture §5, T32, T65)", async () => {
	const made = folderWith();
	const hook = (fields: Record<string, unknown>) =>
		JSON.stringify({ t: Date.now() - 1000, pid: 5, ...fields });
	const namespace = ["profile_writes", "u1"];
	writeFileSync(
		made.file(5),
		`${[
			hook({
				type: "invoke",
				entry: "e1",
				root_run_id: "e1",
				graph: "intake",
				input: { userId: "u1" },
				configurable: {},
			}),
			hook({
				type: "item",
				hash: "h-w0",
				namespace,
				key: "w-0",
				value: { text: "old" },
			}),
			hook({ type: "snapshot", entry: "e1", namespace, items: ["h-w0"] }),
			hook({
				type: "store",
				entry: "e1",
				node: "write",
				step: 2,
				seq: 1,
				op: "put",
				namespace,
				key: "w-0",
				value: { text: "new" },
			}),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(made.records, {
		...made.intake,
		rootsClosed: (closings: Parameters<typeof Runs.closeEntryRuns>[1]) =>
			Runs.closeEntryRuns(made.records, closings),
		keptEntry: (invoked) => Runs.keepEntry(made.records, made.folder, invoked),
	});
	const run = made.records.runs.ofRunId("e1");
	const answer = storeResponse(made.records, {
		graphId: "intake",
		run: run?.name ?? "",
	});
	expect(answer.status).toBe(200);
	const view = (await answer.json()) as StoreView;
	expect(view.seedNamespaces).toEqual([{ namespace, size: 1 }]);
	expect(view.changes).toEqual([
		{
			namespace,
			key: "w-0",
			change: "edit",
			before: { text: "old" },
			after: { text: "new" },
		},
	]);
	expect(view.ops.map(({ op }) => op)).toEqual(["put"]);
	expect(
		storeResponse(made.records, { graphId: "intake", run: "r404" }).status,
	).toBe(404);
	made.records.runs.create({
		graphId: "intake",
		name: "r9",
		threadId: "t-r9",
		runId: "run-r9",
		startedBy: "bench",
		byBench: true,
		worktree: "",
		commit: "",
		status: "success",
	});
	const plain = storeResponse(made.records, { graphId: "intake", run: "r9" });
	expect(plain.status).toBe(200);
	expect(((await plain.json()) as StoreView).ops).toEqual([]);
});
