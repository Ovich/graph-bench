// What every case of a set lacks and real use gives (0.4.6): a field an earlier step fills in real use, empty in all the
// cases, is a difference no judge sees: a version that fills it itself wins, and the comparison is not fair. Told only where
// recorded runs show the field filled: a graph's state has many keys that are rightly empty.
import { plural } from "../lib/plural";
import {
	type CaseRecord,
	type ExperimentRecord,
	LINE_MARKS,
	type Records,
} from "../records";
import { shortList } from "./short-list";

/** Fewer cases than this say nothing of what every case lacks. */
const CASES_LEAST = 3;
/** The other runs a field is looked for in, the newest that came to the step. */
const RUNS_COUNTED = 20;
/** The newest runs of the graph those are found among. */
const RUNS_LOOKED_AT = 200;
/** A field filled in a smaller share of them is an exception, not real use. */
const SHARE_LEAST = 0.1;
const FIELDS_SHOWN = 5;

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

/** What every one of these cases lacks and other runs have, in a line; none where that was told of these cases already. */
export function emptyFieldsLines(
	records: Records,
	{ n }: Pick<ExperimentRecord, "n">,
	cases: readonly CaseRecord[],
): string[] {
	if (cases.length < CASES_LEAST) return [];
	const others = filledInOthers(records, cases);
	const counts = new Map<string, number>();
	for (const field of others.flat())
		counts.set(field, (counts.get(field) ?? 0) + 1);
	const names = cases.map(({ name }) => name);
	const told = toldOf(records, n);
	const fields = [...counts]
		.filter(
			([field, count]) =>
				count >= others.length * SHARE_LEAST &&
				cases.every(({ input }) => isEmpty(fieldOf(input, field))) &&
				!names.every((name) => told.fields[field]?.includes(name)),
		)
		.sort(([, one], [, other]) => other - one);
	const [first] = fields;
	if (!first) return [];
	for (const [field] of fields)
		told.fields[field] = [
			...new Set([...(told.fields[field] ?? []), ...names]),
		];
	records.meta.set(LINE_MARKS.emptyFields, JSON.stringify(told));
	const runs = `of ${others.length === RUNS_COUNTED ? "the last " : ""}${plural(others.length, "other run")}`;
	const [filled, them] =
		fields.length > 1
			? [
					`some ${runs}: ${shortList(
						fields.map(([field, count]) => `${field} (${count})`),
						FIELDS_SHOWN,
					)}`,
					"them",
				]
			: [`${first[1]} ${runs}: ${first[0]}`, "it"];
	return [
		`empty in all ${cases.length} cases, filled in ${filled}. If real use fills ${them}, the comparison is not fair: record cases that have ${them}`,
	];
}

const fieldOf = (input: unknown, field: string): unknown =>
	typeof input === "object" && input !== null && Object.hasOwn(input, field)
		? (input as Record<string, unknown>)[field]
		: undefined;

/** By each of the newest other runs that came to what the cases are of, the fields it was given filled. */
function filledInOthers(
	{ runs, state, entries }: Records,
	cases: readonly CaseRecord[],
): string[][] {
	const [of] = cases;
	if (!of) return [];
	const own = new Set(cases.map(({ sourceRun }) => sourceRun));
	const found: string[][] = [];
	for (const run of runs.heads({ graphId: of.graph, limit: RUNS_LOOKED_AT })) {
		if (own.has(run.name)) continue;
		const filled = of.seed
			? entries.filledInputOf(of.graph, run.runId)
			: state.filledBefore(run, of);
		if (filled) found.push(filled);
		if (found.length === RUNS_COUNTED) break;
	}
	return found;
}

function toldOf({ meta }: Records, experiment: number): Told {
	const kept = JSON.parse(
		meta.get(LINE_MARKS.emptyFields) || "null",
	) as Told | null;
	return kept?.experiment === experiment ? kept : { experiment, fields: {} };
}
