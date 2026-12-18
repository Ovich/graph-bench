// `gbench notes exp:<n> [--group] [--type '<name>' <note ids>]` (node-replay §3 experiment/ notes): the notes the agent
// kept on an experiment's samples, listed with their ids; `--group` prints them for grouping into failure types with the
// counts so far; `--type` files notes under a type the agent proposes, which the person confirms in the chat.
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { Records, SampleNote } from "../records";
import type { ExperimentContext } from "./experiment-verb";

const FORM = "gbench notes exp:<n> [--group] [--type '<name>' <note ids>]";

/** A note's id across the experiment: `<sample-id>#<n>`. */
export const noteIdOf = (note: Pick<SampleNote, "sampleId" | "n">): string =>
	`${note.sampleId}#${note.n}`;

function notesOf(records: Records, n: number): SampleNote[] {
	const ids = [
		...new Set(records.experiments.held(n).map((each) => each.sampleId)),
	];
	return ids.flatMap((sampleId) => records.notes.of(sampleId));
}

/** Each type with its count, then the notes no type holds. */
function typeLines(records: Records, n: number, notes: SampleNote[]): string[] {
	const types = records.noteTypes.of(n);
	const filed = new Set(types.flatMap((type) => type.notes));
	const unfiled = notes.filter((note) => !filed.has(noteIdOf(note))).length;
	return [
		...types.map((type) => `  ${type.name}: ${type.notes.length}`),
		types.length ? `  no type: ${unfiled}` : "  none yet",
	];
}

const noteLine = (note: SampleNote) => `${noteIdOf(note)}  ${note.words}`;

export async function notesVerb(
	context: ExperimentContext,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const [address, ...ids] = request.args;
	const n = Number(/^exp:(\d+)$/.exec(address ?? "")?.[1]);
	const { records } = context;
	if (!n) return refused(context, "notes", "notes takes an experiment", [FORM]);
	if (!records.experiments.get(n))
		return refused(context, "notes", `no experiment exp:${n}`, [
			gbenchLine("experiment", "--list"),
		]);
	const notes = notesOf(records, n);
	const typeName =
		typeof request.flags.type === "string"
			? request.flags.type.trim()
			: undefined;
	if (typeName !== undefined) {
		const known = new Set(notes.map(noteIdOf));
		const strangers = ids.filter((id) => !known.has(id));
		if (!typeName || !ids.length || strangers.length)
			return refused(
				context,
				"notes",
				strangers.length
					? `not a note of exp:${n}: ${strangers.join(", ")}`
					: "--type takes a name and the ids of its notes",
				[gbenchLine("notes", `exp:${n}`, "--group")],
			);
		records.noteTypes.set(n, typeName, [...new Set(ids)]);
		return answerOf(
			context,
			"notes",
			[
				`${typeName}: ${new Set(ids).size} notes of exp:${n}; propose it to the person in the chat, they confirm or rename it`,
				...typeLines(records, n, notes),
			].join("\n"),
			[gbenchLine("export", `exp:${n}`, "notes")],
			EXIT.done,
			{ types: records.noteTypes.of(n) },
		);
	}
	const isGrouping = request.flags.group === true;
	return answerOf(
		context,
		"notes",
		[
			`${notes.length} notes on exp:${n}'s samples${isGrouping ? ": group them into failure types, each filed with --type, for the person to confirm in the chat" : ""}`,
			...notes.map(noteLine),
			...(isGrouping ? ["types so far:", ...typeLines(records, n, notes)] : []),
		].join("\n"),
		isGrouping
			? [`gbench notes exp:${n} --type '<name>' <note ids>`]
			: [gbenchLine("notes", `exp:${n}`, "--group")],
		EXIT.done,
		{
			notes: notes.map((note) => ({ id: noteIdOf(note), ...note })),
			...(isGrouping ? { types: records.noteTypes.of(n) } : {}),
		},
	);
}
