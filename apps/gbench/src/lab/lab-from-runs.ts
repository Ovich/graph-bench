// `gbench lab --from-runs <graph_id>[/recording:<n>] --call <node|label|n> --tag <t>` (recorded-cases): one lab a
// matching recorded model call of a run batch, the cases an experiment may take. A call that already has its lab keeps
// it: run again, nothing is opened twice, only tagged.

import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import { callNumber } from "./lab-addresses";
import type { LabContext } from "./lab-context";
import { openedLab } from "./lab-opening";

const RUNS_READ = 500;

/** A call's node as one dotted label: `section-review › rewrite`, `section-review/rewrite` and `section-review.rewrite` read alike. */
const labelOf = (node: string) =>
	node
		.trim()
		.toLowerCase()
		.replace(/\s*[›/.]\s*/g, ".");

/** A call's own labels (run name, tags), kept in its params when the stream or the hook saw them. */
export const labelsOfCall = (params: unknown): string[] => {
	const labels = (params as { labels?: unknown } | null | undefined)?.labels;
	return Array.isArray(labels)
		? labels.filter((each): each is string => typeof each === "string")
		: [];
};

/** `--call` names a node or a call label, exact or as a prefix (`section-review` takes `section-review.rewrite`). */
export const callMatches = (
	call: string,
	node: string | undefined,
	labels: string[] = [],
) => {
	const wanted = labelOf(call);
	return [node, ...labels].some((each) => {
		if (!each) return false;
		const have = labelOf(each);
		return have === wanted || have.startsWith(`${wanted}.`);
	});
};

const slug = (text: string, most: number) =>
	text
		.replace(/[^\w.-]+/g, "-")
		.replace(/-+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, most)
		.replace(/-$/, "");

/** A lab name a recorded call keeps across reruns: its case, its run, its label (or node), its number in the run. */
const labNameOf = (base: string, run: string, label: string, n: number) =>
	[slug(base, 28), slug(run, 10), slug(label, 16), `c${n}`]
		.filter(Boolean)
		.join("-");

export function labsFromRuns(
	context: LabContext,
	typed: string,
	call: string | undefined,
	tags: string[],
): VerbAnswer {
	// `<graph_id>`, `<graph_id>/recording:<n>`, `recording:<n>`, or `*`: every graph (app-captured runs included)
	const match =
		/^(?:recording:(\d+)|(\*|[^/*]+?)(?:\/recording:(\d+))?)$/.exec(typed);
	if (!match || !call || !tags.length)
		return refused(
			context,
			"lab",
			"--from-runs takes <graph_id>, <graph_id>/recording:<n>, recording:<n> or '*', with --call <node|label|n> and --tag <t>",
			["gbench lab --help"],
		);
	const graphId = match[2] && match[2] !== "*" ? match[2] : undefined;
	const recordingText = match[1] ?? match[3];
	const recording = recordingText ? Number(recordingText) : undefined;
	const byNumber = /^\d+$/.test(call) ? Number(call) : undefined;
	if (byNumber !== undefined && !graphId)
		return refused(
			context,
			"lab",
			"a call number needs its graph: --from-runs <graph_id> --call <n>; or name the call's node or label",
			["gbench lab --help"],
		);
	const runs = context.records.runs.list({
		...(graphId ? { graphId } : {}),
		...(recording !== undefined ? { recording } : {}),
		limit: RUNS_READ,
	});
	if (!runs.length)
		return refused(
			context,
			"lab",
			`no recorded run of ${typed}: record a batch first (gbench record on, then run the graph)`,
			[gbenchLine("record", "on")],
		);
	// a call's lab already open: the newest lab opened from that address
	const openFrom = new Map<string, string>();
	for (const lab of context.records.labs.list())
		if (lab.source.from === "call" && !openFrom.has(lab.source.address))
			openFrom.set(lab.source.address, lab.name);
	const taken = new Set(context.records.labs.list().map((lab) => lab.name));
	let opened = 0;
	let kept = 0;
	let unlabelled = 0;
	const failed: string[] = [];
	for (const run of [...runs].reverse()) {
		const models = Calls.read(context.records, run)
			.map((each) => each.record)
			.filter((record) => record.kind === "model" && record.n !== undefined);
		unlabelled += models.filter(
			(record) => !labelsOfCall(record.params).length,
		).length;
		const calls = models.filter((record) =>
			byNumber !== undefined
				? record.n === byNumber
				: callMatches(call, record.node, labelsOfCall(record.params)),
		);
		for (const record of calls) {
			const n = record.n as number;
			const address = `${run.graphId}/${run.name}/${callNumber(n)}`;
			const existing = openFrom.get(address);
			if (existing) {
				context.records.labs.addTags(existing, tags);
				kept += 1;
				continue;
			}
			const label = labelsOfCall(record.params)[0] ?? record.node;
			const base = labNameOf(run.caseName ?? "", run.name, label, n);
			let name = base;
			for (let k = 2; taken.has(name); k += 1) name = `${base}-k${k}`;
			const answer = openedLab(context, address, { as: name });
			const lab = (answer.data as { lab?: unknown }).lab;
			if (answer.exit !== 0 || typeof lab !== "string") {
				failed.push(`${address}: ${answer.text.split("\n")[0]}`);
				continue;
			}
			context.records.labs.addTags(lab, tags);
			taken.add(lab);
			opened += 1;
		}
	}
	const tag = tags[0] as string;
	if (!opened && !kept)
		return refused(
			context,
			"lab",
			`no model call ${call} in ${runs.length} recorded runs of ${typed}${unlabelled ? ` (${unlabelled} of their model calls carry no label, only a node: recorded before labels were kept, or the code sets none; record again with this build, or name the node)` : ""}${failed.length ? `; ${failed.slice(0, 3).join("; ")}` : ""}`,
			[graphId ? gbenchLine("show", graphId) : gbenchLine("record")],
		);
	return answerOf(
		context,
		"lab",
		[
			`tag:${tag}: ${opened} labs opened, ${kept} already open, from ${runs.length} recorded runs of ${typed}, call ${call}`,
			...failed.slice(0, 5).map((line) => `not opened: ${line}`),
		].join("\n"),
		[gbenchLine("experiment", "--cases", `tag:${tag}`)],
		EXIT.done,
		{ tag, opened, kept, failed: failed.length },
	);
}
