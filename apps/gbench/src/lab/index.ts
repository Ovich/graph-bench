// lab (call-labs §3): a call worked as plain text. A call's request rebuilt and written as a lab's files, sent as
// variants through the bench's own client, its tries recorded and read back; Copy ↑ and `--find` on a call.
// Hides the folder and `.lab/`, the snapshot, the splice, the change kinds, the thinking rule, the match check, the
// send order and the anthropic-version per language. Imports neither runs/, discovery/ nor instance/.

import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import type { Records } from "../records";
import { copiedUpTo, copyOutLine, foundWords } from "./context-copy";
import {
	finishedTagged,
	forgetGone,
	sendWaitLines,
	sentTagged,
} from "./lab-batch";
import type { LabContext } from "./lab-context";
import { labsFromRuns } from "./lab-from-runs";
import { importedFiles } from "./lab-import";
import { resendNextLines } from "./lab-next-lines";
import { openedLab } from "./lab-opening";
import { columnCopy, labList, labPage } from "./lab-page";
import { ranFromPage } from "./lab-run";
import { askedTry, type SendOptions, sentLab } from "./lab-sending";
import { type LabShowOptions, labShownFor } from "./lab-show";
import { LabReading } from "./reading";
import { WHY_MOST } from "./reading/consts";
import type { LabReadContext } from "./reading/lab-context";
import { labsFolderOf } from "./reading/lab-folder";
import { tagShown } from "./tag-show";

export type { LabContext } from "./lab-context";
export type { LabReadContext } from "./reading/lab-context";

const text = (value: string | boolean | undefined): string | undefined =>
	typeof value === "string" ? value : undefined;

function numberOf(value: string | boolean | undefined): number | undefined {
	return typeof value === "string" ? Number(value) : undefined;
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

/** Where the person sees it: what an agent gives them. */
const pageOf = ({ pageUrl }: LabContext, lab: string): { page?: string } =>
	pageUrl ? { page: `${pageUrl}#lab:${lab}` } : {};

/** The line saying where the two are seen. */
const bothOn = (context: LabContext, lab: string): string => {
	const { page } = pageOf(context, lab);
	return page ? `\nthe page, both side by side: ${page}` : "";
};

/** A lab's verb answered as an act on the lab the page shows (call-lab#D2). */
function actedOn(
	context: LabContext,
	lab: string,
	line: string,
	data: unknown,
): VerbAnswer {
	return {
		...answerOf(
			context,
			"lab",
			line,
			[gbenchLine("show", `lab:${lab}`)],
			EXIT.done,
			data,
		),
		address: `gbench://${context.records.project.name}/lab:${lab}`,
		...pageOf(context, lab),
		acted: true,
	};
}

/** `--beside <lab>` and `--alone` (call-lab#D2): one call on the page, or two. */
function paired(verb: VerbHandler<Records>): VerbHandler<Records> {
	return async (context, request) => {
		const { beside, alone } = request.flags;
		if (beside === undefined && alone === undefined)
			return verb(context, request);
		const refuse = (why: string) =>
			refused(context, "lab", why, ["gbench lab --help"]);
		const typed = request.args[0];
		const existing = typed ? /^lab:([^/]+)$/.exec(typed)?.[1] : undefined;
		if (existing && !context.records.labs.get(existing))
			return refuse(`no lab ${existing}`);
		if (alone !== undefined) {
			if (!existing || beside !== undefined)
				return refuse(
					"--alone takes a lab alone: gbench lab lab:<name> --alone",
				);
			context.records.labs.setAlone(existing);
			return actedOn(context, existing, `lab ${existing}  alone`, {
				lab: existing,
			});
		}
		const other = text(beside)?.replace(/^lab:/, "");
		if (!other) return refuse("--beside takes a lab's name");
		if (!context.records.labs.get(other)) return refuse(`no lab ${other}`);
		if (request.files || request.flags["from-runs"] !== undefined)
			return refuse("--beside takes one lab, not many");
		if (other === (existing ?? text(request.flags.as ?? request.flags.new)))
			return refuse("a lab cannot be beside itself");
		if (existing) {
			context.records.labs.setBeside(other, existing);
			return actedOn(
				context,
				other,
				`lab ${existing}  beside ${other}${bothOn(context, other)}`,
				{ lab: existing, beside: other },
			);
		}
		const answer = await verb(context, request);
		const lab = (answer.data as { lab?: unknown } | undefined)?.lab;
		if (answer.exit !== 0 || typeof lab !== "string") return answer;
		context.records.labs.setBeside(other, lab);
		return {
			...answer,
			text: `${answer.text}\nbeside ${other}${bothOn(context, other)}`,
			...pageOf(context, other),
			address: `gbench://${context.records.project.name}/lab:${other}`,
		};
	};
}

/** `gbench lab <call|v:variant> --as <name>`, `gbench lab --new <name> [--from <call>]`. */
const openVerb: VerbHandler<Records> = whyMeasured(async (context, request) => {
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
		: undefined;
	if (wrong)
		return refused(context, "lab", `${wrong}; nothing was written`, [
			"gbench lab --help",
		]);
	// a run that has just ended is opened with its last call, which the hook's file alone may hold yet
	Calls.captured.takeIn(context.records);
	const fromRuns = request.flags["from-runs"];
	if (fromRuns !== undefined)
		return labsFromRuns(
			context,
			typeof fromRuns === "string" ? fromRuns : "",
			text(request.flags.call),
			tags,
		);
	if (request.files) {
		const { as, why } = request.flags;
		return importedFiles(context, request.files, {
			tags,
			...(text(as) ? { as: text(as) } : {}),
			...(text(why) ? { why: text(why) } : {}),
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
		// T122: each line once: an unsendable lab's next is its show, the one opening it gave too
		next: [...new Set([...resend.next, ...opened.next])],
	};
});

export const labVerb: VerbHandler<Records> = paired(openVerb);

/** `gbench resend <lab|v:variant> [--n 3] …`, `gbench resend v:<variant>/t:<n> --ask '…'`. */
export const resendVerb: VerbHandler<Records> = whyMeasured(
	async (given, request) => {
		// key-per-send#1251: the key travels with this act only, from the shell that runs it
		const context = {
			...given,
			// a resend is always a send act: no key from the shell is an empty send, refused in its words
			send: request.send ?? {},
			...(request.command ? { command: request.command } : {}),
			...(text(request.flags.ok) ? { unpricedOk: text(request.flags.ok) } : {}),
		};
		const typed = request.args[0];
		const tag = text(request.flags.tag);
		if (tag !== undefined) {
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
			});
		}
		if (request.flags.missing)
			return refused(context, "resend", "--missing finishes a tag: --tag <t>", [
				"gbench resend --help",
			]);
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
				"the lab budget is gone: a changed send counts on the project's daily budget (gbench budget)",
				["gbench resend --help"],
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
	/** `show '<call>[:<block>]' --find 'words'`. */
	find: foundWords,
	/** The read API (call-labs#D25). */
	list: labList,
	page: labPage,
	columnCopy,
	run: ranFromPage,
	...LabReading,
	/** `rates --tag` (lab-tags#1256). */
	showTag: tagShown,
	/** The lines that wait for what is being sent or queued; none when nothing is. */
	sendWaitLines,
	forgetGone,
};
