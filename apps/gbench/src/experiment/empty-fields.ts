// The fields every case of a set has empty (0.4.6): one an earlier step fills in real use is a difference no judge sees: a
// version that fills it itself wins, and the comparison is not fair. Only whoever knows the app can tell which those are,
// and often no recorded run shows it: they are named, never judged.
import {
	type CaseRecord,
	type ExperimentRecord,
	LINE_MARKS,
	type Records,
} from "../records";
import { shortList } from "./short-list";

/** Fewer cases than this say nothing of what every case lacks. */
const CASES_LEAST = 3;
const FIELDS_SHOWN = 5;

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const isEmpty = (value: unknown): boolean =>
	value === undefined ||
	value === null ||
	value === "" ||
	(typeof value === "object" && Object.keys(value).length === 0);

/** What was told of the experiment: by field, the cases it was said empty in. */
interface Told {
	experiment: number;
	fields: Record<string, string[]>;
}

/** What every one of these cases has empty, in a line; none where that was told of these cases already. */
export function emptyFieldsLines(
	{ meta }: Pick<Records, "meta">,
	{ n }: Pick<ExperimentRecord, "n">,
	cases: readonly CaseRecord[],
): string[] {
	if (cases.length < CASES_LEAST) return [];
	const names = cases.map(({ name }) => name);
	const told = toldOf(meta, n);
	const fields = emptyInAll(cases.map(({ input }) => input));
	if (
		fields.every((field) =>
			names.every((name) => told.fields[field]?.includes(name)),
		)
	)
		return [];
	for (const field of fields)
		told.fields[field] = [
			...new Set([...(told.fields[field] ?? []), ...names]),
		];
	meta.set(LINE_MARKS.emptyFields, JSON.stringify(told));
	const them = fields.length > 1 ? "one of them" : "it";
	return [
		`empty in all ${cases.length} cases: ${shortList(fields, FIELDS_SHOWN)}. If real use fills ${them}, the comparison is not fair: record cases that have it`,
	];
}

/** The fields empty in every input, and those of the objects they hold; what a list holds is its items' own. */
function emptyInAll(inputs: readonly unknown[]): string[] {
	const all = inputs.map(fieldsOf);
	return namesIn(all).flatMap((name) => {
		const held = all.map((each) => each[name]);
		if (held.every(isEmpty)) return [name];
		const within = held.map(fieldsOf);
		return namesIn(within)
			.filter((inner) => within.every((each) => isEmpty(each[inner])))
			.map((inner) => `${name}.${inner}`);
	});
}

const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});

/** LangGraph's own keys left out. */
const namesIn = (all: readonly Fields[]): string[] =>
	[...new Set(all.flatMap(Object.keys))].filter(
		(name) => !name.startsWith("__"),
	);

function toldOf(meta: Records["meta"], experiment: number): Told {
	const kept = JSON.parse(
		meta.get(LINE_MARKS.emptyFields) || "null",
	) as Told | null;
	return kept?.experiment === experiment ? kept : { experiment, fields: {} };
}
