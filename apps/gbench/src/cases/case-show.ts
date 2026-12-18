// `gbench show case <name>` (node-replay §3 cases): what a case replays, from where, written as which node.
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";

/** The input printed up to this many characters; `--json` has it whole. */
const INPUT_SHOWN_CHARS = 2_000;

export function showCaseAnswer(
	context: VerbContext<Records>,
	name: string | undefined,
): VerbAnswer {
	const found = name ? context.records.cases.get(name) : undefined;
	if (!found)
		return refused(context, "show", `no case ${name ?? ""}`.trim(), [
			"gbench lab --from-runs <graph_id> --node <node> --tag <t>",
		]);
	const input = JSON.stringify(found.input);
	const fields =
		typeof found.input === "object" && found.input !== null
			? Object.keys(found.input)
			: [];
	return answerOf(
		context,
		"show",
		[
			`case ${found.name} · tag ${found.tag} · ${found.set}`,
			`  ${found.graph} · node ${found.node}${found.namespace ? ` in ${found.namespace}` : ""} · written as ${found.asNode}${found.parent ? ` (parent: ${found.parent.node} after ${found.parent.asNode})` : ""}`,
			`  from ${found.graph}/${found.sourceRun} step ${found.step}, started ${found.startedAt} · ${plural(found.calls, "model call")}`,
			`  configurable: ${Object.keys(found.configurable).join(", ") || "none recorded"}`,
			`  input: ${plural(fields.length, "field")} ${input.length > INPUT_SHOWN_CHARS ? `${input.slice(0, INPUT_SHOWN_CHARS)}… (--json for all)` : input}`,
		].join("\n"),
		[gbenchLine("show", `${found.graph}/${found.sourceRun}`)],
		EXIT.done,
		{ case: found },
	);
}
