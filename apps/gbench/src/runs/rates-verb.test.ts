// grades#1252 PR 2: grade lines on `show <run>`, on `show v:X --answers` and the brief; `gbench rates`, its fan-out
// rule (call grades per call), its filters and refusals.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { repliesBeside } from "../experiment/experiment-replies";
import { labShownFor } from "../lab/lab-show";
import { Records } from "../records";
import { showVerb } from ".";
import { ratesVerb } from "./rates-verb";

const clock = () => new Date("2026-12-11T10:00:00Z");

function opened() {
	const home = mkdtempSync(join(tmpdir(), "gbench-rates-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	const runWith = (
		name: string,
		commit: string,
		caseName: string,
		nodes: string[][],
	) => {
		const run = { graphId: "cv", name };
		records.runs.create({
			...run,
			threadId: `t-${name}`,
			runId: `lg-${name}`,
			startedBy: "graph-bench",
			byBench: true,
			worktree: "",
			commit,
			caseName,
			startedAt: clock().toISOString(),
			status: "success",
		});
		for (const [i, path] of nodes.entries())
			records.calls.add(run, {
				kind: "model",
				n: i + 1,
				node: path.at(-1) ?? "x",
				path,
				step: 1,
				state: "ended",
				source: "live",
			});
		return run;
	};
	return { records, context, runWith };
}

const call = (run: string, n: number) => ({
	kind: "call" as const,
	graphId: "cv",
	run,
	n,
});

test("rates: per node over the runs that reached it; a Send fan-out counts per call; ungraded nodes; run grades", async () => {
	const { records, context, runWith } = opened();
	// one run: planner once, the writer reached by 3 Send calls; a nested path maps to its top-level node
	runWith("r1", "aaa111", "c2", [
		["planned"],
		["write"],
		["write"],
		["write"],
		["sub:x", "inner"],
	]);
	runWith("r2", "aaa111", "c2", [["planned"]]);
	records.grades.add({ target: call("r1", 2), ok: true, why: "w", by: "ids" });
	records.grades.add({ target: call("r1", 3), ok: true, why: "w", by: "ids" });
	records.grades.add({ target: call("r1", 1), ok: false, why: "p", by: "ids" });
	records.grades.add({
		target: call("r1", 1),
		ok: true,
		why: "regraded",
		by: "ids",
	});
	records.grades.add({
		target: { kind: "run", graphId: "cv", run: "r1" },
		ok: true,
		why: "r",
		by: "ids",
	});
	const answer = await ratesVerb(context, {
		verb: "rates",
		args: ["cv"],
		flags: {},
		folder: "",
	});
	expect(answer.exit).toBe(EXIT.done);
	expect(answer.text).toContain("call grades count per call");
	expect(answer.text).toContain(
		"write: 2 pass / 2 graded / 3 calls reached (in 1 run) (by ids)",
	);
	expect(answer.text).toContain(
		"planned: 1 pass / 1 graded / 2 calls reached (in 2 runs) (by ids)",
	);
	expect(answer.text).toContain("sub: 0 graded / 1 call reached (in 1 run)");
	expect(answer.text).toContain("runs: 1 pass / 1 graded / 2 runs (by ids)");
	expect(answer.text).toContain("versions present: aaa111 (2 runs)");
});

test("rates: --by, --case, --version prefix, two blocks, a third refused, an unknown version refused", async () => {
	const { records, context, runWith } = opened();
	runWith("r1", "aaa111", "c2", [["planned"]]);
	runWith("r2", "bbb222+0f0f0f0f", "c3", [["planned"]]);
	records.grades.add({ target: call("r1", 1), ok: true, why: "p", by: "ids" });
	records.grades.add({
		target: call("r2", 1),
		ok: false,
		why: "p",
		by: "terms",
	});
	const rates = (flags: Record<string, string>) =>
		ratesVerb(context, { verb: "rates", args: ["cv"], flags, folder: "" });
	expect((await rates({ by: "terms" })).text).not.toContain("by ids");
	expect((await rates({ case: "c2" })).text).not.toContain("by terms");
	const two = (await rates({ version: "aaa,bbb" })).text;
	expect(two.indexOf("version aaa:")).toBeLessThan(two.indexOf("version bbb:"));
	expect((await rates({ version: "a,b,c" })).exit).toBe(EXIT.refused);
	const unknown = await rates({ version: "ccc" });
	expect(unknown.exit).toBe(EXIT.refused);
	expect(unknown.text).toContain("versions present:");
});

test("grade lines: show <run> under the run and its calls, one per grader; unchanged with none", async () => {
	const { records, context, runWith } = opened();
	runWith("r1", "aaa111", "c2", [["planned"], ["write"]]);
	const show = async () =>
		(
			await showVerb(context, {
				verb: "show",
				args: ["cv/r1"],
				flags: {},
				folder: "",
			})
		).text;
	const before = await show();
	expect(before).not.toContain("grade:");
	records.grades.add({
		target: call("r1", 2),
		ok: true,
		why: "ids ok",
		by: "ids",
	});
	records.grades.add({
		target: call("r1", 2),
		ok: false,
		why: "AWS",
		by: "terms",
	});
	records.grades.add({
		target: { kind: "run", graphId: "cv", run: "r1" },
		ok: true,
		why: "r",
		by: "ids",
	});
	const after = await show();
	expect(after).toContain('grade: pass "ids ok" (by ids)');
	expect(after).toContain('grade: fail "AWS" (by terms)');
	expect(after).toContain('grade: pass "r" (by ids)');
});

test("grade lines: --answers and the brief carry each try's grades and one count line per grader", () => {
	const { records, context } = opened();
	records.labs.create({
		name: "w",
		source: { from: "new" },
		folder: join(context.folder, "w"),
	});
	records.variants.add({ name: "w", lab: "w", snapshot: "s", changes: [] });
	for (const n of [1, 2])
		records.tries.add({
			variant: "w",
			round: 1,
			n,
			kind: "try",
			status: "answered",
			cost: 0,
			response: { content: [{ type: "text", text: `a${n}` }] },
		} as never);
	records.grades.add({
		target: { kind: "try", variant: "w", n: 1 },
		ok: true,
		why: "ok",
		by: "ids",
	});
	records.grades.add({
		target: { kind: "try", variant: "w", n: 2 },
		ok: false,
		why: "no",
		by: "ids",
	});
	const answers = labShownFor(context as never, "v:w", { answers: true });
	expect(answers.text).toContain('grade: fail "no" (by ids)');
	expect(answers.text).toContain("grades: 1 pass · 1 fail (by ids)");
	const json = answers.data as { sides: { tries: { grades: unknown[] }[] }[] };
	expect(json.sides[0]?.tries[0]?.grades).toEqual([
		{ by: "ids", ok: true, why: "ok" },
	]);
	const brief = repliesBeside(context as never, undefined, "w", undefined, [
		"response.text",
	]).join("\n");
	expect(brief).toContain('v:w/t:1 grade: pass "ok" (by ids)');
	expect(brief).toContain("grades: 1 pass · 1 fail (by ids)");
});
