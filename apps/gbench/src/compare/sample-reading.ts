// How a sample is read by its judges and checks (node-replay §3 compare): the nodes a criterion reads, as text. A reader of
// the project's (`readers/<name>.mjs`, `export default ({ nodes, sources }) => text`) reads them itself, or leaves the
// sample out (`{ leftOut: '<why>' }`); without one, one node reads as its output pretty-printed, several each under its name.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { type NodesWanted, nodesIn, runScript } from "../lib/check-scripts";
import type { SampleRecord } from "../records";

/** What a judge reads of a sample, or why it reads nothing. */
export type SampleText = string | { leftOut: string };

/** Where the project's readers are: its folder in the bench's home. */
export const readerFileOf = (recordsFolder: string, name: string): string =>
	join(recordsFolder, "readers", `${name}.mjs`);

/** What is wrong with `--reader <name>`, or nothing. */
export function readerError(
	recordsFolder: string,
	name: string,
): string | undefined {
	if (!/^[\w-]+$/.test(name)) return `reader ${name}: a file's name`;
	const file = readerFileOf(recordsFolder, name);
	return existsSync(file) ? undefined : `reader ${name}: no ${file}`;
}

/** An output as text: a string as it is, anything else as pretty JSON. */
export const outputText = (output: unknown): string =>
	typeof output === "string" ? output : JSON.stringify(output, null, 2);

function plainText(
	nodes: SampleRecord["nodes"],
	wanted: NodesWanted,
): SampleText {
	const read = nodesIn(nodes, wanted);
	if (!read.length)
		return {
			leftOut: `no output of ${wanted === "*" ? "any node" : wanted.join(", ")}`,
		};
	if (read.length === 1) return outputText(read[0]?.output);
	return read
		.map(({ node, output }) => `### ${node}\n${outputText(output)}`)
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
