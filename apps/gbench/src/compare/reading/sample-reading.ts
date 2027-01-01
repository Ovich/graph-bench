// How a sample is read by its judges and checks (node-replay §3 compare): the nodes a criterion reads, as text. A reader of
// the project's (`readers/<name>.mjs`, `export default ({ nodes, sources }) => text`) reads them itself, may say what its
// text is (`read-forms.ts`), or leaves the sample out (`{ leftOut: '<why>' }`); without one, the default reader
// (node-replay#D18): a node whose output holds messages reads as its last AI message's text, any other as its output
// pretty-printed; several nodes each under `### <node>`. A whole graph's sample is also given its store (`store`, a
// StoreView), and its default reading ends on the store's changes (store-capture §5).
import { existsSync } from "node:fs";
import type { ReadText } from "@graph-bench/contracts";
import { ChatMessages, type Part } from "@graph-bench/langgraph";
import {
	nodesIn,
	probeScript,
	runScript,
	runScriptAside,
	type ScriptInputAsked,
} from "../../lib/check-scripts";
import {
	isScriptPath,
	type SampleRecord,
	type ScriptPlaces,
	scriptFileOf,
} from "../../records/reader";
import { READER_GIVES, textInForm } from "./read-forms";
import { storeChangesText } from "./store-view";

/** What a judge reads of a sample, or why it reads nothing. */
export type SampleText = string | { leftOut: string };

/** The same, with what a reader said its text is. */
export type SampleRead = Pick<ReadText, "text" | "form"> | { leftOut: string };

/** What a judge reads where an output holds no character at all. */
export const EMPTY_SHOWN = "(empty)";

export const readerFileOf = (places: ScriptPlaces, name: string): string =>
	scriptFileOf(places, "readers", name);

/** What is wrong with a reader's file: it is there, it loads, it is a function; run on nothing. */
export function readerError(
	places: ScriptPlaces,
	name: string,
	self: readonly string[],
): string | undefined {
	const file = readerFileOf(places, name);
	if (!existsSync(file))
		return isScriptPath(name)
			? `reader ${name}: no file ${file}`
			: `reader ${name}: name its file beside this one, ./readers/${name}.mjs`;
	const probed = probeScript(file, self);
	if ("failed" in probed) return `reader ${name}: ${probed.failed}`;
	return probed.answers
		? undefined
		: `reader ${name}: its default export is not a function ({ nodes, sources }) => ${READER_GIVES}`;
}

/** An output as text: a string as it is, anything else as pretty JSON. */
export const outputText = (output: unknown): string =>
	typeof output === "string" ? output : JSON.stringify(output, null, 2);

/** An output there is nothing in: no word, no field. */
export const isEmptyText = (text: string): boolean =>
	/^\s*(null|""|\{\s*\}|\[\s*\])?\s*$/.test(text);

/** The AI messages of every list in a node's output (`messages`, or any key a dict state keeps them under). */
const aiMessagesIn = (output: unknown) =>
	typeof output === "object" && output !== null && !Array.isArray(output)
		? Object.values(output).flatMap((value) =>
				Array.isArray(value) ? ChatMessages.aiOf(value) : [],
			)
		: [];

/** A message's text; a message that only calls tools reads as its calls, one a line. */
function aiMessageText(parts: Part[]): string {
	const text = parts
		.flatMap((part) => (part.type === "text" ? [part.text] : []))
		.join("");
	if (text) return text;
	return parts
		.flatMap((part) =>
			part.type === "tool_use"
				? [`${part.name}(${JSON.stringify(part.input ?? {})})`]
				: [],
		)
		.join("\n");
}

/** What a judge reads of one node's output without a reader: its last AI message's text, else its output as text. */
export function nodeOutputText(output: unknown): string {
	const last = aiMessagesIn(output).at(-1);
	return last ? aiMessageText(last.message.parts) : outputText(output);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A whole graph's final state as what its run changed (T49): each key whose value differs from the input's, compact; of a
 * list the input began, only what was added. Never the whole state: a judge reads what the graph did.
 */
export function changedStateText(values: unknown, input: unknown): string {
	if (!isRecord(values)) return outputText(values);
	const given = isRecord(input) ? input : {};
	const lines = Object.entries(values).flatMap(([key, value]) => {
		const was = given[key];
		if (Bun.deepEquals(value, was)) return [];
		const isGrown =
			Array.isArray(value) &&
			Array.isArray(was) &&
			was.length > 0 &&
			was.every((each, at) => Bun.deepEquals(each, value[at]));
		return isGrown
			? [
					`${key} (+${value.length - was.length}): ${JSON.stringify(value.slice(was.length))}`,
				]
			: [`${key}: ${JSON.stringify(value)}`];
	});
	return lines.length ? ["### state changed", ...lines].join("\n") : "";
}

/** A whole graph's final state: marked so, or, recorded before the mark, the last node of a sample with a store. */
const isFinalStateOf = (
	{ nodes, store }: SampleRecord,
	entry: SampleRecord["nodes"][number],
) => entry.isFinalState ?? (store !== undefined && entry === nodes.at(-1));

function plainText(sample: SampleRecord, wanted: string[]): string {
	const read = nodesIn(sample.nodes, wanted) as SampleRecord["nodes"];
	const textOf = (entry: SampleRecord["nodes"][number]) =>
		isFinalStateOf(sample, entry)
			? changedStateText(entry.output, sample.sources)
			: nodeOutputText(entry.output);
	const [only] = read;
	if (read.length === 1 && only) return textOf(only);
	return read
		.map((entry) => `### ${entry.node}\n${textOf(entry)}`)
		.join("\n\n");
}

/** What a sample holds at the nodes, read without a reader: as text, a whole graph's final state as what it changed, then the store's changes where the run made any. */
export function heldIn(sample: SampleRecord, wanted: string[]): string {
	const read = plainText(sample, wanted);
	return sample.store?.changes.length
		? `${read}\n\n${storeChangesText(sample.store)}`
		: read;
}

const readerAnswer = (answer: unknown, name: string): SampleRead => {
	if (typeof answer === "string") return { text: answer };
	if (answer && typeof answer === "object" && "leftOut" in answer)
		return { leftOut: String((answer as { leftOut: unknown }).leftOut) };
	if (answer && typeof answer === "object" && "error" in answer)
		return {
			leftOut: `reader ${name} throws: ${String((answer as { error: unknown }).error)}`,
		};
	return (
		textInForm(answer) ?? {
			leftOut: `reader ${name} answered ${JSON.stringify(answer) ?? String(answer)}, expected ${READER_GIVES}`,
		}
	);
};

const readerInputsOf = (
	samples: readonly SampleRecord[],
	wanted: string[],
): ScriptInputAsked[] =>
	samples.map(({ nodes, sources, store }) => ({
		nodes,
		sources,
		arg: "",
		wanted,
		...(store ? { store } : {}),
	}));

const readerTextsOf = (
	samples: readonly SampleRecord[],
	name: string,
	ran: ReturnType<typeof runScript>,
): Map<string, SampleRead> =>
	new Map(
		samples.map((sample, at) => [
			sample.id,
			"failed" in ran
				? { leftOut: `reader ${name} ${ran.failed}` }
				: readerAnswer(ran.answers[at], name),
		]),
	);

/** How long a page waits for a reader on one replay. */
const PAGE_READER_LIMIT_MS = 5_000;

/** A sample through the project's reader `name`, for the page: nothing the bench does waits for it. */
export async function sampleReadAside(
	sample: SampleRecord,
	wanted: string[],
	reader: ScriptPlaces & { name: string; self: readonly string[] },
): Promise<SampleRead> {
	const { name } = reader;
	const file = readerFileOf(reader, name);
	if (!existsSync(file)) return { leftOut: `reader ${name}: no file ${file}` };
	const ran = await runScriptAside(
		file,
		readerInputsOf([sample], wanted),
		reader.self,
		PAGE_READER_LIMIT_MS,
	);
	return readerTextsOf([sample], name, ran).get(sample.id) as SampleRead;
}

/** Each sample as its judges read the nodes `wanted`, by sample id, with what its reader said the text is. */
export function samplesReadInForm(
	samples: readonly SampleRecord[],
	wanted: string[],
	reader: ScriptPlaces & { name?: string; self: readonly string[] },
): Map<string, SampleRead> {
	const { name } = reader;
	if (!name)
		return new Map(
			samples.map((sample) => [
				sample.id,
				nodesIn(sample.nodes, wanted).length
					? { text: heldIn(sample, wanted) }
					: { leftOut: `no output of ${wanted.join(", ")}` },
			]),
		);
	return readerTextsOf(
		samples,
		name,
		runScript(
			readerFileOf(reader, name),
			readerInputsOf(samples, wanted),
			reader.self,
		),
	);
}

/** The texts alone: what is judged, measured, compared and labelled goes by them, whatever they are. */
export const samplesRead = (
	...asked: Parameters<typeof samplesReadInForm>
): Map<string, SampleText> =>
	new Map(
		[...samplesReadInForm(...asked)].map(([id, read]) => [
			id,
			"text" in read ? read.text : read,
		]),
	);
