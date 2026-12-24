// `gbench find "<text>" [--node <n>]` (trace#1264, node-replay#D10): the calls whose answer holds a sentence, else whose
// request does; then the replayed samples whose node, by name or output, holds it. `--node` keeps that node's only.
import { type Block, EXIT } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { gbenchLine, RECORD_ON_LINE } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext, VerbHandler } from "../lib/verb-handler";
import type { Records, RunFacts } from "../records";
import { folderRunsOf } from "./folder-runs";
import { runOfAddress } from "./run-verbs";

const HITS_SHOWN = 20;
const EXCERPT_SIDE = 60;
const RUNS_SEARCHED = 500;

interface FindHit {
	address: string;
	at?: string;
	node: string;
	where: "answer" | "request";
	block: string;
	excerpt: string;
}

const flat = (text: string): string => text.replace(/\s+/g, " ");

/** The match with its surroundings, on one line. */
function excerptOf(text: string, at: number, length: number): string {
	const from = Math.max(0, at - EXCERPT_SIDE);
	const to = Math.min(text.length, at + length + EXCERPT_SIDE);
	return `${from > 0 ? "…" : ""}${text.slice(from, to)}${to < text.length ? "…" : ""}`;
}

/** A sample's node whose name or output holds the text. */
interface NodeHit {
	sample: string;
	node: string;
	excerpt: string;
}

const SAMPLES_SEARCHED = 200;

function nodeHitsOf(
	context: VerbContext<Records>,
	wanted: string,
	node: string | undefined,
): NodeHit[] {
	return context.records.samples
		.holding(wanted, SAMPLES_SEARCHED)
		.flatMap((sample) =>
			sample.nodes.flatMap((each) => {
				if (node && each.node !== node) return [];
				const text = flat(
					typeof each.output === "string"
						? each.output
						: JSON.stringify(each.output),
				);
				const at = text.toLowerCase().indexOf(wanted);
				if (at < 0 && !each.node.toLowerCase().includes(wanted)) return [];
				return [
					{
						sample: sample.id,
						node: each.node,
						excerpt: at < 0 ? "(its name)" : excerptOf(text, at, wanted.length),
					},
				];
			}),
		);
}

function hitsOf(
	runs: RunFacts[],
	context: VerbContext<Records>,
	wanted: string,
	node: string | undefined,
): FindHit[] {
	const hits: FindHit[] = [];
	for (const run of runs)
		for (const { detail, request } of Calls.details(context, run)) {
			if (node && detail.row.node !== node) continue;
			const where = (blocks: readonly Block[], kind: FindHit["where"]) => {
				for (const block of [...blocks].reverse()) {
					const text = flat(block.text);
					const at = text.toLowerCase().indexOf(wanted);
					if (at >= 0)
						return {
							address: detail.row.address ?? `${run.graphId}/${run.name}`,
							...(detail.row.sentAt ? { at: detail.row.sentAt } : {}),
							node: detail.row.node,
							where: kind,
							block: block.address,
							excerpt: excerptOf(text, at, wanted.length),
						};
				}
				return undefined;
			};
			const hit = where(detail.response, "answer") ?? where(request, "request");
			if (hit) hits.push(hit);
		}
	const answers = hits.filter((hit) => hit.where === "answer");
	return answers.length ? answers : hits;
}

export const findVerb: VerbHandler<Records> = async (context, request) => {
	const typed = request.args.join(" ").trim();
	if (!typed)
		return refused(
			context,
			"find",
			'find needs the text to look for: gbench find "<text>"',
			[gbenchLine("find", '"<text>"')],
		);
	Calls.captured.readNow(context.records, {
		folder: context.records.project.captureFolder,
	});
	const scope =
		typeof request.flags.in === "string" ? request.flags.in : undefined;
	let runs: RunFacts[];
	let scopeName: string;
	let searched: { recording: number } | { run: string };
	let recordingNumber: number | undefined;
	let limited = false;
	if (scope?.includes("/")) {
		const folder = folderRunsOf(context);
		const run = runOfAddress(folder, context, "find", scope);
		if ("exit" in run) return run;
		const row = folder.records.runs.get(run);
		runs = row ? [row] : [];
		scopeName = `${run.graphId}/${run.name}`;
		searched = { run: scopeName };
		recordingNumber = row?.recording;
	} else {
		const recording =
			scope === undefined
				? Math.max(
						0,
						...context.records.recordings.list().map((each) => each.id),
					)
				: Number(scope);
		// no recording yet: no call to search, the replayed samples still are
		if (scope !== undefined && (!Number.isInteger(recording) || recording <= 0))
			return refused(
				context,
				"find",
				`--in takes a recording number or <graph_id>/<run>, not ${scope}`,
				[gbenchLine("record")],
			);
		if (scope !== undefined && !context.records.recordings.get(recording))
			return refused(context, "find", `no recording ${recording}`, [
				gbenchLine("record"),
			]);
		runs = context.records.runs
			.heads({ recording, limit: RUNS_SEARCHED })
			.reverse();
		scopeName = recording ? `rec ${recording}` : "no recording";
		searched = { recording };
		recordingNumber = recording;
		limited = runs.length === RUNS_SEARCHED;
	}
	const wanted = flat(typed).toLowerCase();
	const node =
		typeof request.flags.node === "string" ? request.flags.node : undefined;
	const hits = hitsOf(runs, context, wanted, node);
	const nodeHits = nodeHitsOf(context, wanted, node);
	const where = hits[0]?.where ?? null;
	const lines = hits.length
		? [
				`${hits.length} call${hits.length === 1 ? "" : "s"} in ${scopeName} hold${hits.length === 1 ? "s" : ""} "${typed}" in ${where === "answer" ? "the answer" : "the request"}`,
				...hits
					.slice(0, HITS_SHOWN)
					.map(
						(hit) =>
							`  ${hit.address}  ${hit.at ? new Date(hit.at).toTimeString().slice(0, 8) : "--:--:--"}  ${hit.node}  ${hit.where === "answer" ? "in answer" : `in request · ${hit.block}`}  ${hit.excerpt}`,
					),
				...(hits.length > HITS_SHOWN
					? [`  … and ${hits.length - HITS_SHOWN} more`]
					: []),
			]
		: [
				recordingNumber === 0
					? "no recording yet: no call was kept to search"
					: `no call in ${scopeName} holds "${typed}"`,
			];
	if (nodeHits.length)
		lines.push(
			`${nodeHits.length} replayed step${nodeHits.length === 1 ? "" : "s"} hold${nodeHits.length === 1 ? "s" : ""} "${typed}"`,
			...nodeHits
				.slice(0, HITS_SHOWN)
				.map((hit) => `  ${hit.sample}  ${hit.node}  ${hit.excerpt}`),
			...(nodeHits.length > HITS_SHOWN
				? [`  … and ${nodeHits.length - HITS_SHOWN} more`]
				: []),
		);
	if (limited)
		lines.push(
			`only the latest ${RUNS_SEARCHED} runs of ${scopeName} were searched`,
		);
	return answerOf(
		context,
		"find",
		lines.join("\n"),
		hits[0]
			? [
					hits[0].where === "answer"
						? gbenchLine("show", `${hits[0].address}:response`)
						: gbenchLine(
								"show",
								`${hits[0].address}:${hits[0].block}`,
								"--full",
							),
				]
			: // with no recording, the line that makes one: the person's yes (V1-34)
				[
					recordingNumber === 0
						? RECORD_ON_LINE
						: gbenchLine(
								"record",
								...(recordingNumber === undefined
									? []
									: [String(recordingNumber)]),
							),
				],
		EXIT.done,
		{ text: typed, scope: searched, where, hits, nodes: nodeHits },
	);
};
