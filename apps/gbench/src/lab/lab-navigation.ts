// A variant's neighbours and notes on its tries (exp-reading-2#1250): its children across labs, a try's asks, and the
// spans an answer copied verbatim from its request. Shown, never judged.
import { replyValueAt, structuredOf } from "../lib/reply-paths";
import type { TryRecord, VariantRecord } from "../records";
import {
	answerTextsOf,
	answerWordsOf,
	type CopiedSpan,
	copiedLines,
	copiedSpansOf,
	inputTextsOf,
	inputWindowsOf,
} from "./copied-spans";
import type { LabContext } from "./lab-context";
import { readBody } from "./lab-folder";
import { firstLineOf } from "./lab-sending";

/** The variants made from this one, in any lab (`lab v:X --as Y` opens a child in a new lab). */
export const childrenOf = (context: LabContext, name: string): string[] =>
	context.records.labs
		.list()
		.flatMap((lab) => context.records.variants.ofLab(lab.name))
		.filter((each) => each.parent === name)
		.map((each) => each.name);

/** `child: v:Y, v:Z`, or nothing. */
export const childLines = (children: string[]): string[] =>
	children.length
		? [`child: ${children.map((name) => `v:${name}`).join(", ")}`]
		: [];

/** One line per ask of try `n`, named by the try so an ask under a collapsed group still says whose it is. */
export const askedLines = (tries: TryRecord[], n: number): string[] =>
	tries
		.filter((each) => each.kind === "ask" && each.n === n)
		.map((ask) => `    t:${n} asked why: ${firstLineOf(ask.response)}`);

/** The request's windows and text blocks for a variant, from its own stored body (a dropped block is not in it). */
export function inputOfVariant(
	context: LabContext,
	variant: VariantRecord,
): { windows: Map<string, string>; texts: Map<string, string> } {
	const lab = context.records.labs.get(variant.lab);
	const stored = lab ? readBody(lab.folder, variant.name) : undefined;
	return stored
		? { windows: inputWindowsOf(stored), texts: inputTextsOf(stored) }
		: { windows: new Map(), texts: new Map() };
}

/** An answered try's copied spans; nothing for a failed or sending one. */
export function copiedOfTry(
	each: TryRecord,
	windows: Map<string, string>,
): ReturnType<typeof copiedSpansOf> {
	if (each.status !== "answered" || windows.size === 0) return [];
	const value = structuredOf(
		replyValueAt(
			{ response: each.response, usage: each.usage },
			"response.text",
		),
	);
	return copiedSpansOf(answerTextsOf(value), windows);
}

export const copiedJson = (spans: CopiedSpan[]): CopiedSpan[] =>
	spans.map(({ words, block }) => ({ words, block }));

export { answerWordsOf, copiedLines };
