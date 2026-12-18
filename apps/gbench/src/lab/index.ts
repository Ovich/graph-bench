// lab (call-labs §3): a call worked as plain text. A call's request rebuilt and written as a lab's files, sent as
// variants through the bench's own client, its tries recorded and read back; Copy ↑ and `--find` on a call.
// Hides the folder and `.lab/`, the snapshot, the splice, the change kinds, the thinking rule, the match check, the
// send order and the anthropic-version per language. Imports neither runs/, discovery/ nor instance/.

import type { VerbAnswer } from "@graph-bench/contracts";
import { apartOf, Experiment } from "../experiment";
import { refused } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import type { Records } from "../records";
import { blindShown, replyTextOf } from "./blind-answers";
import { BRIEF_DIFF_LINES, WHY_MOST } from "./consts";
import {
	contextCopyOf,
	copiedUpTo,
	copyOutLine,
	foundWords,
} from "./context-copy";
import {
	finishedTagged,
	forgetGone,
	sendWaitLines,
	sentTagged,
} from "./lab-batch";
import type { LabContext, LabReadContext } from "./lab-context";
import { labsFolderOf } from "./lab-folder";
import { labsFromRuns } from "./lab-from-runs";
import { importedFiles } from "./lab-import";
import { resendNextLines } from "./lab-next-lines";
import { openedLab } from "./lab-opening";
import { taggedRates } from "./lab-rates";
import {
	labDetail,
	labList,
	labsOfCall,
	messagesSent,
	variantContext,
} from "./lab-reads";
import { askedTry, type SendOptions, sentLab } from "./lab-sending";
import {
	type LabShowOptions,
	labShownFor,
	requestDiffLines,
	variantDiffLines,
} from "./lab-show";
import { tagShown } from "./tag-show";

export { labLinkedBy } from "./lab-addresses";
export type { LabContext, LabReadContext } from "./lab-context";

const text = (value: string | boolean | undefined): string | undefined =>
	typeof value === "string" ? value : undefined;

function numberOf(value: string | boolean | undefined): number | undefined {
	return typeof value === "string" ? Number(value) : undefined;
}

/** Why a lab that was sent cannot be that case: another lab asks something else there, as the same version. */
function clashOf(context: LabContext, lab: string, of: string) {
	const experiment = context.records.experiments.current();
	if (!experiment) return undefined;
	const before = apartOf(Experiment.versions(context, experiment).values());
	return apartOf(
		Experiment.versions(context, experiment, { lab, of }).values(),
	).find((each) => !before.includes(each));
}

/** A version's words are its name in every list: one too long for them is taken, and told once. */
function whyMeasured(verb: VerbHandler<Records>): VerbHandler<Records> {
	return async (context, request) => {
		const answer = await verb(context, request);
		const { length } = text(request.flags.why) ?? "";
		const note = `--why: ${length} characters; over ${WHY_MOST} the page shows it whole only on hover`;
		return length > WHY_MOST && answer.exit === 0
			? { ...answer, text: `${answer.text}\n${note}` }
			: answer;
	};
}

/** `gbench lab <call|v:variant> --as <name>`, `gbench lab --new <name> [--from <call>]`. */
export const labVerb: VerbHandler<Records> = whyMeasured(
	async (context, request) => {
		// lab-tags#1256: checked before anything is written, added once the lab answers
		const tags = (text(request.flags.tag) ?? "")
			.split(",")
			.map((each) => each.trim())
			.filter(Boolean);
		const bad = tags.find((each) => !/^[A-Za-z0-9_.-]{1,40}$/.test(each));
		if (bad !== undefined || request.flags.tag === true)
			return refused(
				context,
				"lab",
				`--tag takes letters, digits, _ . - (up to 40), comma separated: not ${bad ?? "empty"}`,
				["gbench lab --help"],
			);
		const of = text(request.flags.case);
		const isNoCase =
			request.flags.case !== undefined && !/^[\w.-]{1,60}$/.test(of ?? "");
		const wrong = isNoCase
			? `--case takes one name of letters, digits, _ . -: not ${of ?? "empty"}`
			: of && clashOf(context, text(request.flags.as) ?? "", of);
		if (wrong)
			return refused(context, "lab", `${wrong}; nothing was written`, [
				"gbench lab --help",
			]);
		const fromRuns = request.flags["from-runs"];
		if (fromRuns !== undefined)
			return labsFromRuns(
				context,
				typeof fromRuns === "string" ? fromRuns : "",
				text(request.flags.call),
				tags,
			);
		if (request.files) {
			const { as, why, from } = request.flags;
			return importedFiles(context, request.files, {
				tags,
				...(text(as) ? { as: text(as) } : {}),
				...(text(why) ? { why: text(why) } : {}),
				...(text(from) ? { from: text(from) } : {}),
			});
		}
		const opened = openedLab(
			context,
			request.args[0],
			request.flags,
			request.inputText,
		);
		const lab = (opened.data as { lab?: unknown }).lab;
		if (opened.exit !== 0 || typeof lab !== "string") return opened;
		if (tags.length) context.records.labs.addTags(lab, tags);
		if (of) context.records.labs.setCase(lab, of);
		const held = context.records.labs.get(lab)?.tags.join(", ");
		const resend = resendNextLines(context, lab);
		return {
			...opened,
			text: [opened.text, tags.length ? `tags: ${held}` : "", resend.hint]
				.filter(Boolean)
				.join("\n"),
			next: [...resend.next, ...opened.next],
		};
	},
);

/** `gbench resend <lab|v:variant> [--n 3] …`, `gbench resend v:<variant>/t:<n> --ask '…'`. */
export const resendVerb: VerbHandler<Records> = whyMeasured(
	async (given, request) => {
		// key-per-send#1251: the key travels with this act only, from the shell that runs it
		const context = {
			...given,
			// a resend is always a send act: no key from the shell is an empty send, refused in its words
			send: request.send ?? {},
			...(request.command ? { command: request.command } : {}),
		};
		const typed = request.args[0];
		const tag = text(request.flags.tag);
		const version = text(request.flags.version);
		// `--version` alone: every lab of the experiment that has that version
		if (tag !== undefined || (version !== undefined && !typed)) {
			const solo = ["ask", "set", "without", "drop-thinking"].find(
				(flag) => request.flags[flag] !== undefined,
			);
			if (typed || solo || request.inputText !== undefined)
				return refused(
					context,
					"resend",
					"--tag resends each lab's current variant as it is",
					["gbench resend --help"],
				);
			const send = request.flags.missing ? finishedTagged : sentTagged;
			return send(context, tag, {
				n: numberOf(request.flags.n),
				why: text(request.flags.why),
				dry: request.flags.dry === true,
				...(version === undefined ? {} : { version }),
			});
		}
		if (request.flags.missing || version !== undefined)
			return refused(
				context,
				"resend",
				request.flags.missing
					? "--missing finishes a tag or a version: --tag <t>, or --version v12"
					: "--version sends the labs that have it, never one lab: --version v12, alone or with --tag <t>",
				["gbench resend --help"],
			);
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
			...(request.flags.n === undefined
				? {}
				: { n: numberOf(request.flags.n) }),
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
	},
);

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
	/** Two stored requests, file by file: a version's diff against another. */
	requestDiff: requestDiffLines,
	/** `show '<call>[:<block>]' --find 'words'`. */
	find: foundWords,
	/** The read API (call-labs#D25). */
	list: (context: LabReadContext) => labList(context),
	detail: (context: LabReadContext, name: string) => labDetail(context, name),
	context: variantContext,
	copy: contextCopyOf,
	ofCall: labsOfCall,
	/** `rates --tag` (lab-tags#1256). */
	rates: taggedRates,
	showTag: tagShown,
	/** The lines that wait for what is being sent or queued; none when nothing is. */
	sendWaitLines,
	forgetGone,
	/** A try's reply as a judge reads it: its text and tool calls. */
	replyText: replyTextOf,
	/** The messages a variant's request holds, as text. */
	messages: messagesSent,
	/** `show v:<variant> --blind` (ideas-and-judge#1265). */
	blind: blindShown,
};
