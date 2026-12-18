// `gbench lab --from-runs <graph_id>[/recording:<n>] --call <node|n> --tag <t>` (recorded-cases): one lab a matching
// recorded model call of a run batch, the cases an experiment may take. A call that already has its lab keeps it: run
// again, nothing is opened twice, only tagged.

import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import { callNumber } from "./lab-addresses";
import type { LabContext } from "./lab-context";
import { openedLab } from "./lab-opening";

const RUNS_READ = 500;

/** A lab name from the run's case (or name) and the call's node, kept to the names a lab may take. */
const labNameOf = (base: string, node: string, n?: number) =>
	`${base}-${node}${n === undefined ? "" : `-${n}`}`
		.replace(/[^\w.-]+/g, "-")
		.replace(/-+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 60);

export function labsFromRuns(
	context: LabContext,
	typed: string,
	call: string | undefined,
	tags: string[],
): VerbAnswer {
	const match = /^([^/]+)(?:\/recording:(\d+))?$/.exec(typed);
	if (!match?.[1] || !call || !tags.length)
		return refused(
			context,
			"lab",
			"--from-runs takes <graph_id> or <graph_id>/recording:<n>, with --call <node|n> and --tag <t>",
			["gbench lab --help"],
		);
	const graphId = match[1];
	const recording = match[2] ? Number(match[2]) : undefined;
	const runs = context.records.runs.list({
		graphId,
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
	const byNumber = /^\d+$/.test(call) ? Number(call) : undefined;
	// a call's lab already open: the newest lab opened from that address
	const openFrom = new Map<string, string>();
	for (const lab of context.records.labs.list())
		if (lab.source.from === "call" && !openFrom.has(lab.source.address))
			openFrom.set(lab.source.address, lab.name);
	const taken = new Set(context.records.labs.list().map((lab) => lab.name));
	let opened = 0;
	let kept = 0;
	const failed: string[] = [];
	for (const run of [...runs].reverse()) {
		const calls = Calls.read(context.records, run)
			.map((each) => each.record)
			.filter(
				(record) =>
					record.kind === "model" &&
					record.n !== undefined &&
					(byNumber !== undefined
						? record.n === byNumber
						: record.node === call),
			);
		for (const record of calls) {
			const n = record.n as number;
			const address = `${graphId}/${run.name}/${callNumber(n)}`;
			const existing = openFrom.get(address);
			if (existing) {
				context.records.labs.addTags(existing, tags);
				kept += 1;
				continue;
			}
			let name = labNameOf(
				run.caseName ?? run.name,
				record.node,
				calls.length > 1 ? n : undefined,
			);
			if (taken.has(name))
				name = labNameOf(`${run.caseName ?? ""}${run.name}`, record.node, n);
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
			`no model call ${call} in ${runs.length} recorded runs of ${typed}${failed.length ? `; ${failed.slice(0, 3).join("; ")}` : ""}`,
			[gbenchLine("show", graphId)],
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
