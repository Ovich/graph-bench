// `gbench note <sample-id> '<words>'` (node-replay §3 experiment/ notes): what the agent saw in one sample, kept beside it;
// export and grouping read them later.
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { ExperimentContext } from "./experiment-verb";

export async function noteVerb(
	context: ExperimentContext,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const [sampleId, ...said] = request.args;
	const words = said.join(" ").trim();
	if (!sampleId || !words)
		return refused(context, "note", "note takes a sample's id and your words", [
			"gbench note exp:<n>/<case>/<version>/<k> '<words>'",
		]);
	const { records } = context;
	if (!records.samples.headsNamed([sampleId]).length)
		return refused(context, "note", `no sample ${sampleId}`, [
			"gbench show '@exp'",
		]);
	const note = records.notes.add(sampleId, words);
	return answerOf(
		context,
		"note",
		`note ${note.n} on ${sampleId}: ${words}`,
		[gbenchLine("show", "sample", sampleId)],
		EXIT.done,
		{ note },
	);
}
