// exp-spend (#1248): a bench run started while an experiment is open carries it; the question's runs are priced when
// read and reported beside the labs; the budget gate and the stop modes still count the lab sends alone. The records stay
// open: a bench run's follow goes on reading them after its row is written.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Mandate, RunSpend } from "@graph-bench/contracts";
import { experimentDetail } from "../experiment/experiment-reads";
import { runSpendOf, spendLine } from "../experiment/experiment-run-spend";
import { shownStateOf } from "../experiment/experiment-state";
import { parseCommand, verbHelpText } from "../lib/verb-table";
import { type Records, Records as RecordsOf } from "../records";
import { FolderRuns } from "./folder-runs";

const clock = () => new Date("2026-12-11T10:00:00Z");
const PRICED = "claude-sonnet-5-5";

function mandate(question: string, budget = 5): Mandate {
	return {
		question,
		good: "g",
		read: ["response.content[0].text"],
		budget,
		involve: { mode: "at-end" },
		peers: [],
	} as Mandate;
}

function setup() {
	const home = mkdtempSync(join(tmpdir(), "gbench-exp-spend-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = RecordsOf.open(folder, { home, clock });
	records.recordings.start();
	const runs = new FolderRuns(records, {
		folder,
		clock,
		authHeader: undefined,
		records,
	});
	return { records, runs, context: { records, clock } };
}

/** The run row written as the bench writes it once the stream names the run (startFollowing). */
async function benchRun(
	runs: FolderRuns,
	name: string,
	noExp = false,
): Promise<void> {
	const stream = (async function* () {
		yield { event: "metadata", data: { run_id: `lg-${name}` } };
	})();
	// biome-ignore lint/suspicious/noExplicitAny: the private step every bench start and resume goes through
	await (runs as any).startFollowing(
		{ url: "http://127.0.0.1:1", language: "py" },
		{ graphId: "g", name, threadId: `t-${name}` },
		stream,
		{ input: {}, ...(noExp ? { noExp: true } : {}) },
	);
}

function addCall(
	records: Records,
	name: string,
	n: number,
	model: string,
	tokens = 1_000,
) {
	records.calls.add(
		{ graphId: "g", name },
		{
			kind: "model",
			n,
			node: "plan",
			path: ["plan"],
			step: 1,
			model,
			usage: { input_tokens: tokens, output_tokens: 100 },
			state: "ended",
			source: "live",
		},
	);
}

test.each(["run", "resume"])(
	"a bench %s written while an experiment is open carries it",
	async (verb) => {
		const { records, runs } = setup();
		const id = records.experiments.open({
			question: "q",
			mandate: mandate("q"),
		});
		await benchRun(runs, `${verb}-1`);
		expect(
			records.runs.get({ graphId: "g", name: `${verb}-1` })?.experiment,
		).toBe(id);
	},
);

test("untagged: none open, before it opened, after it ended", async () => {
	const { records, runs } = setup();
	await benchRun(runs, "before");
	const id = records.experiments.open({ question: "q", mandate: mandate("q") });
	records.experiments.update(id, {
		state: "ended",
		ended: clock().toISOString(),
	});
	await benchRun(runs, "after");
	for (const name of ["before", "after"])
		expect(
			records.runs.get({ graphId: "g", name })?.experiment,
		).toBeUndefined();
	expect(records.runs.ofQuestion("q")).toEqual([]);
});

test("--no-exp: a switch of run and resume, in their help; the run is left out", async () => {
	for (const words of [
		["run", "g", "--input", "{}", "--no-exp"],
		["resume", "t1", "--no-exp"],
	]) {
		const parsed = parseCommand(words);
		if (!("entry" in parsed)) throw new Error(`${words[0]} refused --no-exp`);
		expect(parsed.flags["no-exp"]).toBe(true);
		expect(verbHelpText(parsed.entry)).toContain("--no-exp");
	}
	const { records, runs } = setup();
	records.experiments.open({ question: "q", mandate: mandate("q") });
	await benchRun(runs, "out", true);
	expect(
		records.runs.get({ graphId: "g", name: "out" })?.experiment,
	).toBeUndefined();
});

test("an outside run is never tagged, an experiment open", () => {
	const { records } = setup();
	records.experiments.open({ question: "q", mandate: mandate("q") });
	records.runs.create({
		graphId: "g",
		name: "o1",
		threadId: "t-o",
		runId: "lg-o",
		startedBy: "studio",
		byBench: false,
		worktree: "",
		commit: "",
	});
	expect(
		records.runs.get({ graphId: "g", name: "o1" })?.experiment,
	).toBeUndefined();
});

test("the question's runs: an ended experiment's count; priced summed, unpriced named, a zero-call run $0", async () => {
	const { records, runs, context } = setup();
	const first = records.experiments.open({
		question: " q ",
		mandate: mandate("q"),
	});
	await benchRun(runs, "a");
	addCall(records, "a", 1, PRICED);
	addCall(records, "a", 2, "model-nobody-prices");
	records.experiments.update(first, {
		state: "ended",
		ended: clock().toISOString(),
	});
	records.experiments.open({ question: "q", mandate: mandate("q") });
	await benchRun(runs, "b");
	addCall(records, "b", 1, PRICED);
	await benchRun(runs, "empty");
	const spend = runSpendOf(context, "q");
	expect(spend.runs).toBe(3);
	expect(spend.unpriced).toBe(1);
	expect(spend.spent).toBeGreaterThan(0);
	const priced = runSpendOf(context, "q").spent;
	addCall(records, "b", 2, "model-nobody-prices");
	expect(runSpendOf(context, "q")).toEqual({
		spent: priced,
		runs: 3,
		unpriced: 2,
	});
});

test.each<[string, number, RunSpend, string]>([
	[
		"no runs",
		0.5,
		{ spent: 0, runs: 0, unpriced: 0 },
		"samples $0.50 of $5.00 · runs $0.00 (0 runs), outside the budget",
	],
	[
		"no labs",
		0,
		{ spent: 0.25, runs: 1, unpriced: 0 },
		"samples $0.00 of $5.00 · runs $0.25 (1 run), outside the budget",
	],
	[
		"unpriced",
		0.5,
		{ spent: 0.25, runs: 3, unpriced: 2 },
		"samples $0.50 of $5.00 · runs $0.25 (3 runs, 2 unpriced), outside the budget",
	],
])("spendLine: %s", (_case, labs, runs, line) => {
	expect(spendLine(labs, runs, 5)).toBe(line);
});

test("show '@exp' carries the line; --json carries runSpend; the gate still counts the labs alone", async () => {
	const { records, runs, context } = setup();
	const id = records.experiments.open({
		question: "q",
		mandate: mandate("q", 0.5),
	});
	records.experiments.update(id, { state: "agreed" });
	await benchRun(runs, "big");
	addCall(records, "big", 1, PRICED, 400_000);
	const detail = experimentDetail(context, `exp:${id}`);
	expect(detail?.runSpend.runs).toBe(1);
	expect(detail?.runSpend.spent).toBeGreaterThan(0.5);
	expect(detail?.spent).toBe(0);
	const shown = shownStateOf(context, records.experiments.get(id)!);
	expect(shown.state).not.toBe("budget reached");
	expect(shown.spent).toBe(0);
	expect(spendLine(shown.spent, detail!.runSpend, 0.5)).toContain("(1 run)");
});
