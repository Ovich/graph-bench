// `gbench show sample <id> [--node <n>]` (node-replay §3 replay): a sample's calls (model, usage, cost, cache) and its
// nodes' outputs.
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type {
	CaseRecord,
	Records,
	SampleCallRecord,
	SampleRecord,
} from "../records";

/** A node's output printed up to this many characters; `--json` has it whole. */
const OUTPUT_SHOWN_CHARS = 600;

/** `scratch/review-r41-s12/v2/1 · draft on v2 7d02b11 · 2 calls · $0.0123 · cache r 1200 w 0 · 4.2 s` */
export function sampleHead(
	sample: Omit<SampleRecord, "at">,
	node: string,
): string {
	return [
		sample.id,
		`${node} on ${sample.version} ${sample.commit.slice(0, 7)}${sample.through ? ` through ${sample.through}` : ""}`,
		plural(sample.calls.length, "call"),
		moneyText(sample.cost),
		`cache r ${sample.cache.read} w ${sample.cache.write}`,
		`${(sample.ms / 1000).toFixed(1)} s`,
	].join(" · ");
}

export function showSampleAnswer(
	context: VerbContext<Records>,
	id: string | undefined,
	node: string | undefined,
): VerbAnswer {
	const sample = id ? context.records.samples.get(id) : undefined;
	if (!sample)
		return refused(context, "show", `no sample ${id ?? ""}`.trim(), [
			"gbench replay <case> --version <version>",
		]);
	const found = context.records.cases.get(sample.caseName);
	const calls = sample.calls.filter((call) => !node || call.node === node);
	const nodes = sample.nodes.filter((each) => !node || each.node === node);
	return answerOf(
		context,
		"show",
		[
			sampleHead(sample, found?.node ?? sample.caseName),
			...(sample.failed ? [`  failed: ${sample.failed}`] : []),
			...(sample.aside
				? [`  set aside, not counted, in the person's words: “${sample.aside}”`]
				: []),
			...calls.map(callLine),
			...nodes.map(
				(each) =>
					`  output ${each.node}: ${shortened(JSON.stringify(each.output))}`,
			),
		].join("\n"),
		[gbenchLine("show", "case", sample.caseName)],
		EXIT.done,
		{ sample: { ...sample, calls, nodes } },
	);
}

function callLine(call: SampleCallRecord, n: number): string {
	const usage = call.usage as { input?: number | null; output?: number } | null;
	return [
		`  ${n + 1} ${call.node}${call.label ? ` ${call.label}` : ""}`,
		call.model ?? "model unknown",
		...(call.effort ? [`effort ${call.effort}`] : []),
		`in ${usage?.input ?? "?"} out ${usage?.output ?? "?"}`,
		`cache r ${call.cache.read} w ${call.cache.write}`,
		call.cost === null ? "no price" : moneyText(call.cost),
	].join(" · ");
}

const shortened = (text: string) =>
	text.length > OUTPUT_SHOWN_CHARS
		? `${text.slice(0, OUTPUT_SHOWN_CHARS)}… (--json for all)`
		: text;

/** node-replay#D6: a nested node's parent stops after the subgraph's node, so the subgraph runs on past the case's node. */
export const runOnLines = (found: CaseRecord): string[] =>
	found.parent
		? [
				`${found.node} is inside ${found.parent.node}: the subgraph ran on to its end; only ${found.node}'s output is kept`,
			]
		: [];
