// `gbench rates <graph_id>` (grades#1252 §4.2): counts only, per top-level node over the runs that reached it; call
// grades count per call (a Send fan-out reaches a node several times in one run). Reads the records, no server.
import { EXIT } from "@graph-bench/contracts";
import { Lab } from "../lab";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import type { Records, RunRow } from "../records";
import { RUNS_SCAN_MAX } from "./consts";

const HEADER =
	"counts only; call grades count per call (a Send fan-out can reach a node several times in one run); runs that crossed a graph reload are not marked yet";

const plural = (count: number, word: string) =>
	`${count} ${word}${count === 1 ? "" : "s"}`;

/** One version's block: per node and grader, `n pass / m graded / k calls reached (in r runs)`; run grades last. */
function blockOf(
	records: Records,
	graphId: string,
	runs: RunRow[],
	by?: string,
): string[] {
	const names = new Set(runs.map((run) => run.name));
	const calls = records.calls
		.modelNodesOf(graphId)
		.filter((call) => names.has(call.run) && !call.node.startsWith("__"));
	const grades = records.grades
		.list({ graphId, ...(by ? { by } : {}) })
		.filter((grade) => "run" in grade.target && names.has(grade.target.run));
	const lines: string[] = [];
	for (const node of [...new Set(calls.map((call) => call.node))]) {
		const ofNode = calls.filter((call) => call.node === node);
		const reached = `${plural(ofNode.length, "call")} reached (in ${plural(new Set(ofNode.map((call) => call.run)).size, "run")})`;
		const keys = new Set(ofNode.map((call) => `${call.run}/${call.n}`));
		const graded = grades.filter(
			(grade) =>
				grade.target.kind === "call" &&
				keys.has(`${grade.target.run}/${grade.target.n}`),
		);
		const graders = [...new Set(graded.map((grade) => grade.by))];
		if (!graders.length) lines.push(`${node}: 0 graded / ${reached}`);
		for (const grader of graders) {
			const held = graded.filter((grade) => grade.by === grader);
			const pass = held.filter((grade) => grade.ok).length;
			lines.push(
				`${node}: ${pass} pass / ${held.length} graded / ${reached} (by ${grader})`,
			);
		}
	}
	const ofRuns = grades.filter((grade) => grade.target.kind === "run");
	for (const grader of [...new Set(ofRuns.map((grade) => grade.by))]) {
		const held = ofRuns.filter((grade) => grade.by === grader);
		const pass = held.filter((grade) => grade.ok).length;
		lines.push(
			`runs: ${pass} pass / ${held.length} graded / ${plural(runs.length, "run")} (by ${grader})`,
		);
	}
	return lines;
}

export const ratesVerb: VerbHandler<Records> = async (context, request) => {
	const graphId = request.args[0];
	const text = (flag: string) =>
		typeof request.flags[flag] === "string"
			? (request.flags[flag] as string)
			: undefined;
	// lab-tags#1256: a tag's labs, before the graph's refusal
	const tag = text("tag");
	const refusedWith = (why: string) =>
		refused(context, "rates", why, [gbenchLine("rates", "--help")]);
	if (tag && graphId) return refusedWith("a graph_id or --tag, not both");
	if (tag && (text("case") || text("version")))
		return refusedWith("--case and --version count graph runs, not labs");
	if (tag) return Lab.rates(context, tag, text("by"), text("bar"));
	if (text("bar")) return refusedWith("--bar counts a tag's labs: give --tag");
	if (!graphId) return refusedWith("rates needs a graph_id");
	const runs = context.records.runs
		.list({ graphId, limit: RUNS_SCAN_MAX })
		.filter((run) => !text("case") || run.caseName === text("case"));
	const present = [...new Set(runs.map((run) => run.commit))];
	const presentLine = `versions present: ${present.map((v) => `${v || "none"} (${plural(runs.filter((run) => run.commit === v).length, "run")})`).join(", ") || "none"}`;
	const versions = text("version")?.split(",").filter(Boolean) ?? [];
	if (versions.length > 2)
		return refused(context, "rates", "two versions at a time", [
			gbenchLine("rates", graphId),
		]);
	const unknown = versions.find(
		(v) => !present.some((each) => each.startsWith(v)),
	);
	if (unknown)
		return refused(
			context,
			"rates",
			`no run at version ${unknown}; ${presentLine}`,
			[gbenchLine("rates", graphId)],
		);
	const blocks = versions.length
		? versions.flatMap((v) => [
				`version ${v}:`,
				...blockOf(
					context.records,
					graphId,
					runs.filter((run) => run.commit.startsWith(v)),
					text("by"),
				),
			])
		: blockOf(context.records, graphId, runs, text("by"));
	return answerOf(
		context,
		"rates",
		[
			HEADER,
			presentLine,
			...(blocks.length ? blocks : ["no model call yet"]),
		].join("\n"),
		[gbenchLine("show", graphId)],
		EXIT.done,
	);
};
