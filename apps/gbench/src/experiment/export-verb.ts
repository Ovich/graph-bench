// `gbench export exp:<n> samples|calls|verdicts|labels|notes [--out <file>]` (node-replay §3 experiment/ export, research
// rec 6): JSONL, one row per item, every row carrying the `sample_id` the other kinds carry, so a notebook joins them. The
// file stands under the project's bench folder (`exports/`) unless `--out` names one. Verdicts and labels are compare's
// rows, handed in: experiment/ never imports compare/.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import type { Records } from "../records";
import type { ExperimentContext } from "./experiment-verb";
import { noteIdOf } from "./notes-verb";

export type ExportRow = Record<string, unknown> & { sample_id: string };

/** What compare gives the export: its judgements and the person's labels of experiment `n`, by sample. */
export interface JudgingRows {
	verdictRowsOf: (records: Records, n: number) => ExportRow[];
	labelRowsOf: (records: Records, n: number) => ExportRow[];
}

export const EXPORT_KINDS = [
	"samples",
	"calls",
	"verdicts",
	"labels",
	"notes",
] as const;
type ExportKind = (typeof EXPORT_KINDS)[number];

const isExportKind = (word: string | undefined): word is ExportKind =>
	EXPORT_KINDS.includes(word as ExportKind);

const FORM = `gbench export exp:<n> ${EXPORT_KINDS.join("|")} [--out <file>]`;

/** Experiment `n`'s samples, those reused included, each with what its round held it as. */
function heldSamples(records: Records, n: number) {
	return records.experiments.held(n).flatMap((held) => {
		const sample = records.samples.get(held.sampleId);
		return sample ? [{ held, sample }] : [];
	});
}

const sampleRows = (records: Records, n: number): ExportRow[] =>
	heldSamples(records, n).map(({ held, sample }) => ({
		sample_id: sample.id,
		experiment: n,
		case: held.caseName,
		version: held.version,
		k: held.k,
		reused: !sample.id.startsWith(`exp:${n}/`),
		commit: sample.commit,
		...(sample.through ? { through: sample.through } : {}),
		nodes: sample.nodes,
		sources: sample.sources,
		cost: sample.cost,
		cache_read: sample.cache.read,
		cache_write: sample.cache.write,
		ms: sample.ms,
		at: sample.at,
	}));

const callRows = (records: Records, n: number): ExportRow[] =>
	heldSamples(records, n).flatMap(({ sample }) =>
		sample.calls.map((call, at) => ({
			sample_id: sample.id,
			n: at + 1,
			node: call.node,
			...(call.label ? { label: call.label } : {}),
			...(call.model ? { model: call.model } : {}),
			...(call.effort ? { effort: call.effort } : {}),
			usage: call.usage,
			cost: call.cost,
			cache_read: call.cache.read,
			cache_write: call.cache.write,
			...(call.request === undefined ? {} : { request: call.request }),
			...(call.response === undefined ? {} : { response: call.response }),
		})),
	);

/** Experiment `n`'s notes, each with the failure types the agent filed it under. */
export function noteRows(records: Records, n: number): ExportRow[] {
	const types = records.noteTypes.of(n);
	const ids = [
		...new Set(records.experiments.held(n).map((each) => each.sampleId)),
	];
	return ids.flatMap((sampleId) =>
		records.notes.of(sampleId).map((note) => {
			const id = noteIdOf(note);
			return {
				sample_id: sampleId,
				note_id: id,
				n: note.n,
				words: note.words,
				at: note.at,
				types: types
					.filter((type) => type.notes.includes(id))
					.map(({ name }) => name),
			};
		}),
	);
}

/** The default file: `<project bench folder>/exports/exp-<n>-<kind>.jsonl`. */
const defaultFileOf = (records: Records, n: number, kind: ExportKind) =>
	join(records.project.recordsFolder, "exports", `exp-${n}-${kind}.jsonl`);

export function exportVerbOf(judging: JudgingRows): VerbHandler<Records> {
	const rowsOf: Record<
		ExportKind,
		(records: Records, n: number) => ExportRow[]
	> = {
		samples: sampleRows,
		calls: callRows,
		verdicts: judging.verdictRowsOf,
		labels: judging.labelRowsOf,
		notes: noteRows,
	};
	return async (
		context: ExperimentContext,
		request: VerbRequest,
	): Promise<VerbAnswer> => {
		const [address, kind] = request.args;
		const n = /^exp:(\d+)$/.exec(address ?? "")?.[1];
		if (!n || !isExportKind(kind))
			return refused(
				context,
				"export",
				`export takes an experiment and one of ${EXPORT_KINDS.join(", ")}`,
				[FORM],
			);
		const { records } = context;
		if (!records.experiments.get(Number(n)))
			return refused(context, "export", `no experiment exp:${n}`, [
				gbenchLine("experiment", "--list"),
			]);
		const rows = rowsOf[kind](records, Number(n));
		const out =
			typeof request.flags.out === "string" && request.flags.out
				? resolve(context.folder, request.flags.out)
				: defaultFileOf(records, Number(n), kind);
		mkdirSync(dirname(out), { recursive: true });
		writeFileSync(
			out,
			rows.map((row) => JSON.stringify(row)).join("\n") +
				(rows.length ? "\n" : ""),
		);
		return answerOf(
			context,
			"export",
			`${rows.length} ${kind} rows of exp:${n} written to ${out} (JSONL, joined by sample_id)`,
			EXPORT_KINDS.filter((each) => each !== kind).map((each) =>
				gbenchLine("export", `exp:${n}`, each),
			),
			EXIT.done,
			{ file: out, rows: rows.length, kind },
		);
	};
}
