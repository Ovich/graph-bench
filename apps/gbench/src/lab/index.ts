// lab (call-labs §3): a call worked as plain text. A call's request rebuilt and written as a lab's files, sent as
// variants through the bench's own client, its tries recorded and read back; Copy ↑ and `--find` on a call.
// Hides the folder and `.lab/`, the snapshot, the splice, the change kinds, the thinking rule, the match check, the
// budget, the send order and the anthropic-version per language. Imports neither runs/, discovery/ nor instance/.
import type { VerbAnswer } from "@graph-bench/contracts";
import { refused } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import type { Records } from "../records";
import { contextCopyOf, copiedUpTo, foundWords } from "./context-copy";
import type { LabContext, LabReadContext } from "./lab-context";
import { openedLab } from "./lab-opening";
import { labDetail, labList, labsOfCall, variantContext } from "./lab-reads";
import { askedTry, type SendOptions, sentLab } from "./lab-sending";
import { type LabShowOptions, labShownFor } from "./lab-show";

export { labLinkedBy } from "./lab-addresses";
export type { LabContext, LabReadContext } from "./lab-context";

const text = (value: string | boolean | undefined): string | undefined =>
	typeof value === "string" ? value : undefined;

function numberOf(value: string | boolean | undefined): number | undefined {
	return typeof value === "string" ? Number(value) : undefined;
}

/** `gbench lab <call|v:variant> --as <name>`, `gbench lab --new <name> [--from <call>]`. */
export const labVerb: VerbHandler<Records> = async (context, request) =>
	openedLab(context, request.args[0], request.flags);

/** `gbench resend <lab|v:variant> [--n 3] …`, `gbench resend v:<variant>/t:<n> --ask '…'`. */
export const resendVerb: VerbHandler<Records> = async (context, request) => {
	const typed = request.args[0];
	if (!typed)
		return refused(
			context,
			"resend",
			"resend needs a lab: gbench resend <name>",
			["gbench resend --help"],
		);
	const budget = numberOf(request.flags.budget);
	if (budget !== undefined && !(budget >= 0))
		return refused(
			context,
			"resend",
			`--budget takes dollars, not ${String(request.flags.budget)}`,
			[`gbench resend ${typed} --budget 0.15`],
		);
	const question = text(request.flags.ask);
	if (question !== undefined) return askedTry(context, typed, question, budget);
	const options: SendOptions = {
		...(request.flags.n === undefined ? {} : { n: numberOf(request.flags.n) }),
		...(text(request.flags.set) ? { set: text(request.flags.set) } : {}),
		// `--patch <file|->`: the CLI read it into inputText
		...(request.inputText !== undefined ? { patch: request.inputText } : {}),
		...(text(request.flags.why) ? { why: text(request.flags.why) } : {}),
		dry: request.flags.dry === true,
		dropThinking: request.flags["drop-thinking"] === true,
		...(budget === undefined ? {} : { budget }),
	};
	return sentLab(context, typed, options);
};

function open(context: LabContext, from: string, name: string): VerbAnswer {
	return openedLab(context, from, { as: name });
}

function create(
	context: LabContext,
	name: string,
	options: { from?: string } = {},
): VerbAnswer {
	return openedLab(context, undefined, {
		new: name,
		...(options.from ? { from: options.from } : {}),
	});
}

function show(
	context: LabContext,
	ref: string,
	options: LabShowOptions,
): VerbAnswer {
	return labShownFor(context, ref, options);
}

export const Lab = {
	open,
	create,
	send: sentLab,
	ask: askedTry,
	show,
	/** `show '<call>:<block>' --up-to [--check] [--out f]` (PD35). */
	copyUpTo: copiedUpTo,
	/** `show '<call>[:<block>]' --find 'words'`. */
	find: foundWords,
	/** The read API (call-labs#D25). */
	list: (context: LabReadContext) => labList(context),
	detail: (context: LabReadContext, name: string) => labDetail(context, name),
	context: variantContext,
	copy: contextCopyOf,
	ofCall: labsOfCall,
};
