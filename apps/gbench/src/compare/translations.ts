// `gbench compare --translations <file|->` (node-replay T9, the tag's compare --translations): the agent's translations of
// samples whose outputs are not in the person's language, one JSON line a sample, `{"sample":"<id>","text":"…"}`. Kept for
// the person's eyes alone, beside both outputs of a pair on the Calibration screen; never written to a judge's file.
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";

const FORM = `gbench compare --translations <file|->   lines {"sample":"exp:<n>/<case>/<version>/<k>","text":"…"}`;

/** The lines, by sample id; or what is wrong with them. */
export function translationLinesOf(text: string): Map<string, string> | string {
	const held = new Map<string, string>();
	for (const [at, line] of text
		.split("\n")
		.filter((each) => each.trim())
		.entries()) {
		let said: { sample?: unknown; text?: unknown } = {};
		try {
			said = JSON.parse(line) as typeof said;
		} catch {}
		if (typeof said.sample !== "string" || typeof said.text !== "string")
			return `--translations line ${at + 1} is no {"sample":"<id>","text":"…"}`;
		held.set(said.sample, said.text);
	}
	return held.size ? held : "--translations holds no line";
}

export function translationsAnswer(
	context: VerbContext<Records>,
	request: VerbRequest,
): VerbAnswer {
	const lines = translationLinesOf(request.inputText ?? "");
	if (typeof lines === "string")
		return refused(context, "compare", lines, [FORM]);
	const known = new Set(
		context.records.samples.headsNamed([...lines.keys()]).map(({ id }) => id),
	);
	const strangers = [...lines.keys()].filter((id) => !known.has(id));
	if (strangers.length)
		return refused(
			context,
			"compare",
			`no sample ${strangers.slice(0, 3).join(", ")}${strangers.length > 3 ? ` and ${strangers.length - 3} more` : ""}`,
			["gbench show '@exp'"],
		);
	context.records.translations.add(lines);
	return answerOf(
		context,
		"compare",
		`${lines.size} translations kept, for the person alone: shown beside both outputs of a pair on the Calibration screen when both are translated; no judge reads them`,
		[gbenchLine("calibrate")],
		EXIT.done,
		{ translations: lines.size },
	);
}
