// lab (call-labs §3): a call worked as plain text. A call's request rebuilt and written as a lab's files, sent as
// variants through the bench's own client, its tries recorded and read back; Copy ↑ and `--find` on a call.
// Hides the folder and `.lab/`, the snapshot, the splice, the change kinds, the thinking rule, the match check, the
// send order and the anthropic-version per language. Imports neither runs/, discovery/ nor instance/.

import type { VerbAnswer } from "@graph-bench/contracts";
import { refused } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import type { Records } from "../records";
import { labSendsOf, sendKeyOf, sendsLineOf } from "./anthropic-endpoint";
import { BRIEF_DIFF_LINES } from "./consts";
import {
	contextCopyOf,
	copiedUpTo,
	copyOutLine,
	foundWords,
} from "./context-copy";
import type { LabContext, LabReadContext } from "./lab-context";
import { labsFolderOf } from "./lab-folder";
import { resendNextLines } from "./lab-next-lines";
import { openedLab } from "./lab-opening";
import { labDetail, labList, labsOfCall, variantContext } from "./lab-reads";
import { askedTry, type SendOptions, sentLab } from "./lab-sending";
import { type LabShowOptions, labShownFor, variantDiffLines } from "./lab-show";

export { labLinkedBy } from "./lab-addresses";
export type { LabContext, LabReadContext } from "./lab-context";

const text = (value: string | boolean | undefined): string | undefined =>
	typeof value === "string" ? value : undefined;

function numberOf(value: string | boolean | undefined): number | undefined {
	return typeof value === "string" ? Number(value) : undefined;
}

/** `gbench lab <call|v:variant> --as <name>`, `gbench lab --new <name> [--from <call>]`. */
export const labVerb: VerbHandler<Records> = async (context, request) => {
	const opened = openedLab(context, request.args[0], request.flags);
	const lab = (opened.data as { lab?: unknown }).lab;
	if (opened.exit !== 0 || typeof lab !== "string") return opened;
	const resend = resendNextLines(context, lab);
	return {
		...opened,
		text: resend.hint ? `${opened.text}\n${resend.hint}` : opened.text,
		next: [...resend.next, ...opened.next],
	};
};

/** `gbench resend <lab|v:variant> [--n 3] …`, `gbench resend v:<variant>/t:<n> --ask '…'`. */
export const resendVerb: VerbHandler<Records> = async (given, request) => {
	// key-per-send#1251: the key travels with this act only, from the shell that runs it
	const context = {
		...given,
		// a resend is always a send act: no key from the shell is an empty send, refused in its words
		send: request.send ?? {},
		...(request.command ? { command: request.command } : {}),
	};
	const typed = request.args[0];
	if (!typed)
		return refused(
			context,
			"resend",
			"resend needs a lab: gbench resend <name>",
			["gbench resend --help"],
		);
	// experiments#D12, §6: sprint 5's lab budget is gone
	if (request.flags.budget !== undefined)
		return refused(
			context,
			"resend",
			"the lab budget is gone: an experiment's mandate holds the budget",
			["gbench experiment --help"],
		);
	const question = text(request.flags.ask);
	if (question !== undefined) return askedTry(context, typed, question);
	const options: SendOptions = {
		...(request.flags.n === undefined ? {} : { n: numberOf(request.flags.n) }),
		...(text(request.flags.set) ? { set: text(request.flags.set) } : {}),
		// `--patch <file|->`: the CLI read it into inputText
		...(request.inputText !== undefined ? { patch: request.inputText } : {}),
		dry: request.flags.dry === true,
		dropThinking: request.flags["drop-thinking"] === true,
	};
	// exp-reading#1249: one flag, a comma list of block addresses; --why says it unless given
	const without = (text(request.flags.without) ?? "")
		.split(",")
		.map((each) => each.trim())
		.filter(Boolean);
	if (without.length) options.without = without;
	const why =
		text(request.flags.why) ??
		(without.length ? `without ${without.join(", ")}` : undefined);
	if (why) options.why = why;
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
	/** key-per-send#1251: the calling shell's key and base URL for its `resend`, and the brief's and doctor's words on it. */
	sendKeyOf,
	sendsLineOf,
	labSendsOf,
	/** The folder every lab of this project lives in, under its records folder (call-labs#D12); `gbench purge --all` removes it. */
	folderOf: labsFolderOf,
	open,
	create,
	send: sentLab,
	ask: askedTry,
	show,
	/** `show '<call>:<block>' --up-to [--check] [--out f]` (PD35). */
	copyUpTo: copiedUpTo,
	/** A copy's `--out` line under the records folder (fixes#D9). */
	copyOutLine,
	/** A variant's change as a capped diff, for its brief (fixes#D9). */
	diffLines: (context: LabContext, variant: string): string[] =>
		variantDiffLines(context, variant, BRIEF_DIFF_LINES),
	/** `show '<call>[:<block>]' --find 'words'`. */
	find: foundWords,
	/** The read API (call-labs#D25). */
	list: (context: LabReadContext) => labList(context),
	detail: (context: LabReadContext, name: string) => labDetail(context, name),
	context: variantContext,
	copy: contextCopyOf,
	ofCall: labsOfCall,
};
