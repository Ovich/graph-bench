// How a sample is read by its judges and checks (node-replay §3 compare): the nodes a criterion reads, as text. A reader of
// the project's (`readers/<name>.mjs`, `export default ({ nodes, sources }) => text`) reads them itself, or leaves the
// sample out (`{ leftOut: '<why>' }`); without one, the default reader (node-replay#D18): a node whose output holds messages
// reads as its last AI message's text, any other as its output pretty-printed; several nodes each under `### <node>`.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ChatMessages, type Part } from "@graph-bench/langgraph";
import {
	type NodesWanted,
	nodesIn,
	probeScript,
	runScript,
} from "../lib/check-scripts";
import { readersFolderOf, type SampleRecord } from "../records";

/** What a judge reads of a sample, or why it reads nothing. */
export type SampleText = string | { leftOut: string };

/** Where the project's readers are: its folder in the bench's home. */
export const readerFileOf = (recordsFolder: string, name: string): string =>
	join(readersFolderOf(recordsFolder), `${name}.mjs`);

/** What is wrong with a reader's name, or nothing. */
export function readerError(
	recordsFolder: string,
	name: string,
): string | undefined {
	if (!/^[\w-]+$/.test(name)) return `reader ${name}: a file's name`;
	const file = readerFileOf(recordsFolder, name);
	return existsSync(file) ? undefined : `reader ${name}: no ${file}`;
}

/** What is wrong with a reader's file, loaded and run on nothing. */
export function readerProbeFault(
	recordsFolder: string,
	name: string,
	self: readonly string[],
): string | undefined {
	const probed = probeScript(readerFileOf(recordsFolder, name), self);
	if ("failed" in probed) return `reader ${name}: ${probed.failed}`;
	return probed.answers
		? undefined
		: `reader ${name}: its default export is not a function ({ nodes, sources }) => text or ({ leftOut: "<why>" })`;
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

function plainText(
	nodes: SampleRecord["nodes"],
	wanted: NodesWanted,
): SampleText {
	const read = nodesIn(nodes, wanted);
	if (!read.length)
		return {
			leftOut: `no output of ${wanted === "*" ? "any node" : wanted.join(", ")}`,
		};
	if (read.length === 1) return nodeOutputText(read[0]?.output);
	return read
		.map(({ node, output }) => `### ${node}\n${nodeOutputText(output)}`)
		.join("\n\n");
}

const readerAnswer = (answer: unknown, name: string): SampleText => {
	if (typeof answer === "string") return answer;
	if (answer && typeof answer === "object" && "leftOut" in answer)
		return { leftOut: String((answer as { leftOut: unknown }).leftOut) };
	if (answer && typeof answer === "object" && "error" in answer)
		return {
			leftOut: `reader ${name} throws: ${String((answer as { error: unknown }).error)}`,
		};
	return {
		leftOut: `reader ${name} answered ${JSON.stringify(answer) ?? String(answer)}, expected a text or { leftOut }`,
	};
};

/** Each sample as its judges read the nodes `wanted`, by sample id. */
export function samplesRead(
	samples: readonly SampleRecord[],
	wanted: NodesWanted,
	reader: { recordsFolder: string; name?: string; self: readonly string[] },
): Map<string, SampleText> {
	const { name } = reader;
	if (!name)
		return new Map(
			samples.map((sample) => [sample.id, plainText(sample.nodes, wanted)]),
		);
	const ran = runScript(
		readerFileOf(reader.recordsFolder, name),
		samples.map(({ nodes, sources }) => ({ nodes, sources, arg: "", wanted })),
		reader.self,
	);
	return new Map(
		samples.map((sample, at) => [
			sample.id,
			"failed" in ran
				? { leftOut: `reader ${name} ${ran.failed}` }
				: readerAnswer(ran.answers[at], name),
		]),
	);
}
