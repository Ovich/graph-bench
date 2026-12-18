// recorded-cases: an experiment's cases come from recorded calls only; `lab --from-runs` opens them, once each.
import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { folderWith } from "../calls/capture-fixture-files";
import { originOf, originWords, unrecordedOf } from "../experiment/case-origin";
import type { Records } from "../records";
import { callMatches, labsFromRuns } from "./lab-from-runs";

const clock = () => new Date("2026-12-18T10:00:00.000Z");

function batch(records: Records, runs: string[]) {
	for (const [index, name] of runs.entries()) {
		const run = { graphId: "agent", name };
		records.runs.create({
			...run,
			threadId: `t${index}`,
			runId: `lg-${name}`,
			startedBy: "graph-bench",
			byBench: true,
			worktree: "",
			commit: "",
			startedAt: clock().toISOString(),
			caseName: `case-${name}`,
		});
		for (const [n, node] of [
			[1, "plan"],
			[2, "write"],
		] as const)
			records.calls.add(run, {
				kind: "model",
				n,
				node,
				path: [node],
				step: n,
				model: "claude-haiku-5-5",
				params: { model: "claude-haiku-5-5", max_tokens: 64 },
				context: [
					{ role: "user", parts: [{ type: "text", text: `${name} ${node}` }] },
				],
				state: "ended",
				source: "live",
			});
	}
}

test("--from-runs opens one lab a matching recorded call, tags it, and opens nothing twice", () => {
	const { records, folder } = folderWith();
	batch(records, ["r1", "r2", "r3"]);
	const context = { folder, clock, authHeader: undefined, records };
	const first = labsFromRuns(context, "agent", "write", ["dev"]);
	expect(first.exit).toBe(0);
	expect(first.text).toContain("3 labs opened, 0 already open");
	expect(first.next).toEqual(["gbench experiment --cases tag:dev"]);
	const tagged = records.labs.tagged("dev");
	expect(tagged.map((lab) => lab.name).sort()).toEqual([
		"case-r1-write",
		"case-r2-write",
		"case-r3-write",
	]);
	for (const lab of tagged) {
		const origin = originOf(records, lab);
		expect(origin.recorded).toBe(true);
		expect(originWords(origin)).toMatch(/^recorded run r\d, call 2$/);
	}
	const again = labsFromRuns(context, "agent", "write", ["dev", "more"]);
	expect(again.text).toContain("0 labs opened, 3 already open");
	expect(records.labs.tagged("more")).toHaveLength(3);
	const none = labsFromRuns(context, "agent", "nosuch", ["x"]);
	expect(none.exit).not.toBe(0);
	expect(labsFromRuns(context, "agent", "write", []).exit).not.toBe(0);
});

test("a lab written by hand or imported is not from the graph; a variant of a recorded lab is", () => {
	const { records, folder } = folderWith();
	batch(records, ["r1"]);
	const context = { folder, clock, authHeader: undefined, records };
	labsFromRuns(context, "agent", "1", ["dev"]);
	const recorded = records.labs.tagged("dev")[0];
	if (!recorded) throw new Error("no lab");
	for (const [name, source] of [
		["typed", { from: "new" as const }],
		["imported", { from: "request" as const, file: "x.json" }],
	] as const) {
		const at = join(folder, name);
		mkdirSync(at, { recursive: true });
		records.labs.create({ name, source, folder: at });
	}
	const typed = records.labs.get("typed");
	const imported = records.labs.get("imported");
	if (!typed || !imported) throw new Error("no labs");
	expect(originWords(originOf(records, typed))).toBe(
		"not from the graph: written by hand",
	);
	expect(originWords(originOf(records, imported))).toBe(
		"not from the graph: imported request x.json",
	);
	expect(
		unrecordedOf(records, [recorded, typed, imported]).map((lab) => lab.name),
	).toEqual(["typed", "imported"]);
});

test("--call matches a node's label or prefix across graphs, and '*' or recording:<n> need no graph", () => {
	expect(callMatches("section-review.rewrite", "section-review › rewrite")).toBe(true);
	expect(callMatches("section-review", "section-review › rewrite")).toBe(true);
	expect(callMatches("section", "section-review › rewrite")).toBe(false);
	expect(callMatches("rewrite", "section-review › rewrite")).toBe(false);
	const { records, folder } = folderWith();
	batch(records, ["r1"]);
	records.runs.create({
		graphId: "app",
		name: "a1",
		threadId: "ta",
		runId: "app-a1",
		startedBy: "app",
		byBench: false,
		worktree: "",
		commit: "",
		startedAt: clock().toISOString(),
	});
	records.calls.add(
		{ graphId: "app", name: "a1" },
		{
			kind: "model",
			n: 1,
			node: "section-review › rewrite",
			path: ["section-review", "rewrite"],
			step: 1,
			model: "claude-haiku-5-5",
			params: { model: "claude-haiku-5-5", max_tokens: 64 },
			context: [{ role: "user", parts: [{ type: "text", text: "rewrite" }] }],
			state: "ended",
			source: "live",
		},
	);
	const context = { folder, clock, authHeader: undefined, records };
	const answer = labsFromRuns(context, "*", "section-review.rewrite", ["cv"]);
	expect(answer.exit).toBe(0);
	expect(answer.text).toContain("1 labs opened");
	expect(records.labs.tagged("cv").length).toBe(1);
	expect(labsFromRuns(context, "*", "2", ["x"]).exit).not.toBe(0);
});
