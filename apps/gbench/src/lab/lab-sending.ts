// `gbench resend` (call-labs#D14, #D16–#D21, D35 (1), (4)): the lab's files as a variant (the baseline first),
// refused or sent in the method's order, its match checked, its tries said; `--ask` on one try.

import {
	EXIT,
	type ExitCode,
	editOf,
	type LabFileChange,
	type MatchVerdict,
	matchWordsOf,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { Cost, usageOfCall } from "../cost";
import { Experiment, type GateAnswer, type GatedSend } from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { answerText } from "../lib/reply-paths";
import { answerOf, refused } from "../lib/verb-answers";
import type { LabRecord } from "../records";
import { benchKeyMissing } from "./anthropic-endpoint";
import {
	ANTHROPIC_VERSION_OF,
	ASKED_INSTEAD,
	FIRST_LINE_CHARS,
	FREE_TRIES,
	KEY_HINT,
	NEW_LAB_SYSTEM_FILE,
	NEW_LAB_USER_FILE,
	REQUIRED_FILLS,
	REQUIRED_KEYS,
	RESEND_BOUND_MS,
	TRIES_DEFAULT,
	TRIES_MOST,
} from "./consts";
import { editedFiles } from "./file-edits";
import { JsonBytes } from "./json-bytes";
import {
	callAddressOf,
	labAddressOf,
	nextVariantName,
	tryAddress,
} from "./lab-addresses";
import type { LabContext } from "./lab-context";
import {
	betasOf,
	bodyChangesOf,
	fileChangesOf,
	fileOfSpan,
	keptEndings,
	type LabFiles,
	missingFiles,
	missingParams,
	onlyFills,
	snapshotOf,
	UnreadableLabFile,
	type WrittenBody,
} from "./lab-files";
import {
	type LabIndex,
	readBody,
	readFiles,
	readIndex,
	storeVariant,
	writeFiles,
	writeIndex,
} from "./lab-folder";
import { foundCall } from "./lab-opening";
import { estimateOf, type RoundOutcome, sentRound } from "./lab-tries";
import { misnamedLines } from "./misnamed-labs";
import { type BodyChange, splicedBody, topLevelValues } from "./request-body";
import { dollarsInFlight, roomOf } from "./send-room";

export interface SendOptions {
	n?: number;
	set?: string;
	patch?: string;
	why?: string;
	dry?: boolean;
	dropThinking?: boolean;
	/** Blocks left out of the sent body, the lab's files untouched (exp-reading#1249). */
	without?: string[];
}

/** One variant a resend sends: the baseline, more tries of one, or a new one. */
export interface PlannedVariant {
	name: string;
	isNew: boolean;
	parent?: string;
	written: WrittenBody;
	changes: LabFileChange[];
	/** The match check runs on its try 1 (call-labs#D16). */
	checks: boolean;
	/** The baseline unchanged within its free tries (call-labs#D19). */
	free: boolean;
	/** The why of the version it carries to a lab it was never sent on (lab/version-carried.ts); its send records it. */
	why?: string;
}

/** A reply's first line, for a try's row. */
export const firstLineOf = (response: unknown): string => {
	const line = answerText(response).trim().split("\n")[0] ?? "";
	return line.length > FIRST_LINE_CHARS
		? `${line.slice(0, FIRST_LINE_CHARS)}…`
		: line;
};

export { answerText };

export const labAnswer = (
	context: LabContext,
	lab: string,
	text: string,
	next: string[],
	exit: ExitCode,
	data: unknown,
): VerbAnswer => ({
	...answerOf(context, "resend", text, next, exit, data),
	address: `gbench://${context.records.project.name}/lab:${lab}`,
});

/** A resend's or an ask's answer once something was sent: an act (D35 (5)). */
export const sentAnswer = (
	...args: Parameters<typeof labAnswer>
): VerbAnswer => ({
	...labAnswer(...args),
	acted: true,
});

/** A send the experiment's gate stopped (experiments#D12, #D19): its words and exit, nothing sent. */
export function gateRefusal(
	context: LabContext,
	lab: string,
	stopped: Extract<GateAnswer, { go: false }>,
): VerbAnswer {
	return labAnswer(context, lab, stopped.why, stopped.next, stopped.exit, {
		refused: stopped.why.split("\n")[0],
	});
}

function triesOfVariant(context: LabContext, variant: string): number {
	return context.records.tries
		.ofVariant(variant)
		.filter((each) => each.kind === "try").length;
}

/** Whether a send is free (experiments#D12): the unchanged baseline within its free tries, the planned --n included. */
export function isFreeSend(
	plan: Pick<PlannedVariant, "free">,
	n: number,
	triesSoFar: number,
): boolean {
	return plan.free && triesSoFar + n <= FREE_TRIES;
}

/** What the gate is asked of a planned send (ideas-and-judge#1265): whether it is free, a baseline, and its `why`. */
export function gatedSendOf(
	context: LabContext,
	lab: LabRecord,
	plan: PlannedVariant,
	n: number,
	why: string | undefined,
): GatedSend {
	const tries = triesOfVariant(context, plan.name);
	const room = roomOf(context.records);
	// a failed try gave no answer: it uses up no free one; one in flight does, sent yet or not
	const held =
		context.records.tries.answeredOf(plan.name).count +
		room.inFlight(plan.name);
	const stored = Experiment.ideaFacts(context, plan.name);
	const baseline = plan.isNew
		? !plan.parent && plan.name === lab.name && !lab.error
		: stored.baseline === true;
	const edit = plan.isNew ? editOf(plan.changes) : stored.edit;
	// a variant never sent takes this send's why
	const sentWith = (tries === 0 ? why?.trim() : undefined) || stored.why;
	return {
		lab: lab.name,
		variant: plan.name,
		kind: isFreeSend(plan, n, held) ? "free" : "counted",
		...(sentWith ? { why: sentWith } : {}),
		...(edit ? { edit } : {}),
		...(baseline ? { baseline } : {}),
		inFlight: dollarsInFlight(context.records),
		...unpricedIn(context, plan.written),
	};
}

/** The answers of a variant, or of one round of it, that no price covered. */
export const unknownCosts = (
	context: LabContext,
	variant: string,
	round?: number,
): number[] =>
	context.records.tries
		.ofVariant(variant)
		.filter(
			(each) =>
				each.status === "answered" &&
				each.cost === undefined &&
				(round ?? each.round) === each.round,
		)
		.map((each) => each.n);

/** Dollars spent, and what is not known of them: never $0.00 for an answer that was billed. */
export const spentText = (dollars: number, unknown: number): string =>
	unknown === 0
		? moneyText(dollars)
		: `${dollars ? `${moneyText(dollars)} and ` : ""}an unknown sum (${plural(unknown, "sample")} of a model without a price)`;

/** The model of a body no price is known for. */
const unpricedIn = (
	context: LabContext,
	written: WrittenBody,
): Pick<GatedSend, "unpriced"> => {
	const model = modelOf(written);
	return estimateOf(context, model, written.body.toString("utf8")) === null
		? { unpriced: model ?? "a request without a model" }
		: {};
};

/** The changes a send makes to its parent's body; the thinking rule applied (call-labs#D3, PD64). */
function bodyChanges(
	parent: WrittenBody,
	files: LabFiles,
	dropThinking: boolean,
): BodyChange[] | "thinking" {
	const changes = bodyChangesOf(parent, files);
	const firstEdit = Math.min(
		...changes.flatMap((change) => {
			if (change.kind !== "block") return [];
			const span = parent.spans.find((each) => each.address === change.address);
			return span ? [span.start] : [];
		}),
	);
	const thinkingAfter = parent.spans.filter(
		(span) =>
			(span.type === "thinking" || span.type === "redacted_thinking") &&
			span.start > firstEdit,
	);
	if (thinkingAfter.length === 0) return changes;
	if (!dropThinking) return "thinking";
	return [
		...changes,
		...thinkingAfter.map(
			(span): BodyChange => ({ kind: "drop-block", address: span.address }),
		),
	];
}

function newVariant(
	lab: LabRecord,
	parentName: string | undefined,
	parent: WrittenBody,
	labFiles: LabFiles,
	dropThinking: boolean,
	name: string,
	drops: BodyChange[],
): PlannedVariant | "thinking" {
	const edits = bodyChanges(parent, labFiles, dropThinking);
	if (edits === "thinking") return "thinking";
	// D38: a lab written new sends no empty system, and stores what it sends (D32)
	const emptyNew =
		lab.source.from === "new" && !labFiles[NEW_LAB_SYSTEM_FILE]?.trim();
	// exp-reading#1249: a --without block once, even when the thinking rule or D38 drops it too
	const dropped = new Set(
		edits.flatMap((each) => (each.kind === "drop-block" ? [each.address] : [])),
	);
	const keyDropped = (key: string) =>
		(key === "system" && emptyNew) ||
		edits.some((each) => each.kind === "drop-key" && each.key === key);
	const extra = drops.filter((each) =>
		each.kind === "drop-block"
			? !dropped.has(each.address)
			: each.kind !== "drop-key" || !keyDropped(each.key),
	);
	// a whole turn dropped takes its blocks' own drops (the thinking rule's) with it
	const turns = extra.flatMap((each) =>
		each.kind === "drop-block" && !each.address.includes(".")
			? [each.address]
			: [],
	);
	const changes: BodyChange[] = [
		...edits.filter(
			(each) =>
				each.kind !== "drop-block" ||
				!turns.some((turn) => each.address.startsWith(`${turn}.`)),
		),
		...extra,
		...(emptyNew ? [{ kind: "drop-key", key: "system" } as const] : []),
	];
	const spliced = splicedBody(parent, changes);
	// the variant's files are what it sent: the dropped blocks' files left out, the lab's own untouched
	const gone = new Set(
		parent.spans
			.filter((span) =>
				drops.some(
					(each) =>
						(each.kind === "drop-block" &&
							(each.address === span.address ||
								span.address.startsWith(`${each.address}.`))) ||
						(each.kind === "drop-key" &&
							span.address.startsWith(`${each.key}[`)),
				),
			)
			.map(fileOfSpan),
	);
	const files = Object.fromEntries(
		Object.entries(labFiles).filter(([file]) => !gone.has(file)),
	);
	const fileChanges = fileChangesOf(parent.files, files);
	return {
		name,
		isNew: true,
		...(parentName ? { parent: parentName } : {}),
		written: { ...spliced, files },
		changes: fileChanges,
		checks:
			lab.source.from === "call" &&
			!lab.error &&
			onlyFills(parent.files, files, fileChanges),
		free: false,
	};
}

/** The body changes `--without` makes, or why it is refused (exp-reading#1249). */
export function dropsOf(
	parent: WrittenBody,
	files: LabFiles,
	without: string[],
): BodyChange[] | string {
	if (without.length === 0) return [];
	const addresses = parent.spans.map((span) => span.address);
	const owner = (address: string) => address.replace(/\[\d+\]$/, "");
	// a turn's own address (`messages[N]`) names all its blocks: a turn left empty goes whole
	const turnOf = (address: string) => /^messages\[\d+\]$/.exec(address)?.[0];
	const named = without.flatMap((address) =>
		turnOf(address)
			? parent.spans
					.filter((span) => span.address.startsWith(`${address}.`))
					.map((span) => span.address)
			: [address],
	);
	for (const address of without) {
		const spans = turnOf(address)
			? parent.spans.filter((span) => span.address.startsWith(`${address}.`))
			: parent.spans.filter((each) => each.address === address);
		if (spans.length === 0)
			return `--without ${address}: no such block; the lab's: ${addresses.join(", ")}`;
		for (const span of spans) {
			if (span.type === "tool_use" || span.type === "tool_result")
				return `--without ${address}: a ${span.type} block breaks its pair; edit the turn in the files instead`;
			if (files[fileOfSpan(span)] !== parent.files[fileOfSpan(span)])
				return `--without ${address}: its file is edited too; drop or edit it, not both`;
		}
	}
	const top = topLevelValues(parent.body);
	const changes: BodyChange[] = [];
	const groups = new Set(named.map(owner));
	for (const group of groups) {
		const all = parent.spans.filter((span) => owner(span.address) === group);
		const every = all.every((span) => named.includes(span.address));
		if (group === "system" && (typeof top.system === "string" || every)) {
			// a string system is one block: its bytes alone would leave `"system":`; an emptied one is never `system: []`
			changes.push({ kind: "drop-key", key: "system" });
			continue;
		}
		const turn = turnOf(group.replace(/\.content$/, ""));
		if (every && turn) {
			// a turn left empty goes whole; the API joins the same-role turns either side
			if (
				all.some(
					(span) => span.type === "tool_use" || span.type === "tool_result",
				)
			)
				return `--without ${turn}: a tool turn breaks its pair; edit the turn in the files instead`;
			changes.push({
				kind: "drop-block",
				address: turn,
				whole: turnRangeOf(parent.body, Number(/\d+/.exec(turn)?.[0])),
			});
			continue;
		}
		for (const span of all)
			if (named.includes(span.address))
				changes.push({
					kind: "drop-block",
					address: span.address,
					whole: blockRangeOf(parent.body, span),
				});
	}
	return changes;
}

/** A turn's whole object in the body's `messages`. */
function turnRangeOf(
	body: Buffer,
	index: number,
): { start: number; end: number } {
	const json = new JsonBytes(body);
	const messages = json
		.members(json.root())
		.find((member) => member.key === "messages")?.value;
	const turn = messages ? json.elements(messages)[index] : undefined;
	if (!turn) throw new Error(`no turn ${index} in the body`);
	return turn;
}

/** A block's whole object in the body: a text block's span is its text alone (captured-body-spans). */
function blockRangeOf(
	body: Buffer,
	span: { start: number; end: number },
): { start: number; end: number } {
	const json = new JsonBytes(body);
	const top = json.members(json.root());
	const messages = top.find((member) => member.key === "messages")?.value;
	const holders = [
		top.find((member) => member.key === "system")?.value,
		...(messages ? json.elements(messages) : []).map(
			(message) =>
				json.members(message).find((field) => field.key === "content")?.value,
		),
	];
	for (const holder of holders)
		if (holder && !json.isString(holder))
			for (const block of json.elements(holder))
				if (block.start <= span.start && span.end <= block.end) return block;
	return span;
}

/** What a resend of the lab's files sends (call-labs#D14). */
export function plannedVariants(
	context: LabContext,
	lab: LabRecord,
	index: LabIndex,
	files: LabFiles,
	dropThinking: boolean,
	without: string[] = [],
): PlannedVariant[] | string {
	const base = index.base;
	const parent = readBody(lab.folder, base);
	if (!parent) return "the lab's recorded body is missing from .lab/";
	files = keptEndings(parent.files, files);
	const drops = dropsOf(parent, files, without);
	if (typeof drops === "string") return drops;
	const changed =
		fileChangesOf(parent.files, files).length > 0 || drops.length > 0;
	const taken = context.records.variants.takenNames();
	const sourceParent =
		lab.source.from === "variant" ? lab.source.variant : undefined;
	const make = (name: string, parentName: string | undefined) =>
		newVariant(lab, parentName, parent, files, dropThinking, name, drops);
	if (base === null && lab.error) {
		if (!changed)
			return "this call failed: change its files or name blocks with --without, then resend";
		const first = make(lab.name, undefined);
		// call-labs#D14: its first send is matched against nothing, the call failed
		return first === "thinking" ? "thinking" : [{ ...first, checks: true }];
	}
	// a lab opened from v:X has v:X itself as its baseline, already sent: its first send is the change alone, named as given
	if (base === null && sourceParent) {
		if (!changed)
			return `nothing changed from v:${sourceParent}: change the lab's files or name blocks with --without, then resend`;
		const first = make(lab.name, sourceParent);
		return first === "thinking" ? "thinking" : [first];
	}
	const baseline: PlannedVariant = {
		name: base ?? lab.name,
		isNew: base === null,
		written: parent,
		changes: [],
		// a lab with no call to compare to says so on its first send (call-labs#D16)
		checks: base === null,
		free: (base ?? lab.name) === lab.name,
	};
	if (!changed) return [baseline];
	const next = make(nextVariantName(lab.name, taken), base ?? lab.name);
	if (next === "thinking") return "thinking";
	return base === null ? [baseline, next] : [next];
}

/** The first key the API requires that the files still hold as missing (call-labs#D18, D38). */
export function requiredMissingIn(files: LabFiles): string | undefined {
	return missingParams(files).find((key) => REQUIRED_KEYS.includes(key));
}

/** The plans that may leave; when the baseline may not, the first that does says the lab's match (call-labs#D16). */
function sendablePlans(
	lab: LabRecord,
	plans: PlannedVariant[],
): PlannedVariant[] {
	const kept = plans.filter((plan) => sendable(lab, plan.written.files));
	const first = kept[0];
	if (!first || kept.length === plans.length || lab.source.from === "call")
		return kept;
	return [{ ...first, checks: true }, ...kept.slice(1)];
}

export const sendable = (lab: LabRecord, files: LabFiles): boolean =>
	!requiredMissingIn(files) &&
	(lab.source.from !== "new" || !!files[NEW_LAB_USER_FILE]?.trim());

/** A lab written new is refused while its user message is empty (D38); a call's lab sends as recorded (D3). */
function emptyUserRefusal(
	context: LabContext,
	lab: LabRecord,
	files: LabFiles,
): VerbAnswer | undefined {
	if (lab.source.from !== "new" || files[NEW_LAB_USER_FILE]?.trim()) return;
	return refused(context, "resend", `write ${NEW_LAB_USER_FILE} first`, [
		gbenchLine("show", `lab:${lab.name}`),
	]);
}

/** Why a lab's sends are compared with nothing, whatever they answer (call-labs#D14, #D16); undefined for a call's lab. */
export function nothingToCompare(lab: LabRecord): MatchVerdict | undefined {
	// call-labs#D14: a failed call's lab compares with nothing, whatever its first send answered
	if (lab.error)
		return { verdict: "nothing to compare", why: "the call failed" };
	// call-labs#D16: a lab with no call to compare says so at its first send, whatever it answered
	if (lab.source.from !== "call")
		return {
			verdict: "nothing to compare",
			why:
				lab.source.from === "variant"
					? `opened from v:${lab.source.variant}`
					: lab.source.from === "request"
						? "an imported request"
						: "a lab written by hand",
		};
	return undefined;
}

/** The variant's match verdict from its try 1 (call-labs#D16). */
export function matchOf(
	context: LabContext,
	lab: LabRecord,
	outcome: RoundOutcome,
): MatchVerdict | undefined {
	const none = nothingToCompare(lab);
	if (none || lab.source.from !== "call") return none;
	const first = outcome.tries[0];
	if (first?.answer.status !== 200) return undefined;
	const address = callAddressOf(lab.source.address);
	const found = address ? foundCall(context, address) : undefined;
	const callInput =
		typeof found === "object" ? usageOfCall(found.call).input : null;
	if (callInput === null || first.usage.input === null)
		return { verdict: "nothing to compare", why: "the call has no usage" };
	const by = Math.abs(first.usage.input - callInput);
	return by === 0
		? { verdict: "matches" }
		: { verdict: "differs", byTokens: by };
}

function roundLines(
	variant: string,
	outcome: RoundOutcome | undefined,
	n: number,
): string[] {
	if (!outcome) return [`  ${n} samples still answering`];
	return [
		...outcome.tries.map((each) => {
			const took = (
				(each.answer.timing.ended - each.answer.timing.sent) /
				1000
			).toFixed(1);
			const status =
				each.answer.status === 200 && !each.answer.error
					? `answered  ${each.cost === null ? "cost —" : moneyText(each.cost)}  ${took} s  ${firstLineOf(each.answer.message)}`
					: `failed  ${each.answer.status} ${each.answer.error?.type ?? ""}: ${each.answer.error?.message ?? ""}  ${each.estimated && each.cost !== null ? `about ${moneyText(each.cost)}, by estimate` : "no cost"}`;
			return `  ${tryAddress(variant, each.n)}  ${status}`;
		}),
		...(outcome.stoppedAfterFirst
			? ["  sample 1 failed: the others were not sent"]
			: []),
	];
}

/** Resolved before anything is sent: the lab, its files with the edits, what goes. */
export interface PreparedSend {
	lab: LabRecord;
	index: LabIndex;
	files: LabFiles;
	/** What `--set` and `--patch` changed, not in the folder yet. */
	edits: LabFiles;
	ignored: string[];
	/** The blocks `--without` leaves out (exp-reading#1249). */
	without: string[];
	plans: PlannedVariant[];
	/** A variant addressed directly (`resend v:<variant>`): its own body, its tries. */
	direct: boolean;
}

export function prepared(
	context: LabContext,
	typed: string,
	options: SendOptions,
): PreparedSend | VerbAnswer {
	const address = labAddressOf(typed);
	if (address && address.kind !== "variant" && address.kind !== "lab")
		return refused(
			context,
			"resend",
			`resend takes a lab or v:<variant>, not ${typed}`,
			["gbench resend --help"],
		);
	const variantName = address?.kind === "variant" ? address.variant : undefined;
	const variant = variantName
		? context.records.variants.get(variantName)
		: undefined;
	const labName =
		variant?.lab ?? (address?.kind === "lab" ? address.lab : typed);
	const lab = context.records.labs.get(labName);
	if (!lab || (variantName && !variant)) {
		// fixes#D9 (v1-X4): the closest name, else the project's labs
		const lines = variantName
			? misnamedLines(context, "variant", variantName)
			: misnamedLines(context, "lab", labName);
		const why = variantName
			? `no variant v:${variantName}`
			: `no lab ${labName}`;
		return refused(
			context,
			"resend",
			lines.hint ? `${why}\n${lines.hint}` : why,
			lines.next,
		);
	}
	const held = lab;
	const index = readIndex(lab.folder);
	if (variantName && options.without?.length)
		return refused(
			context,
			"resend",
			"--without takes a lab's blocks: resend the lab, not v:<variant>",
			[gbenchLine("resend", lab.name, "--without", options.without.join(","))],
		);
	if (variantName && variant) {
		const written = readBody(lab.folder, variantName);
		if (!written)
			return refused(context, "resend", `v:${variantName}'s body is missing`, [
				gbenchLine("show", `lab:${lab.name}`),
			]);
		const missing = requiredMissingIn(written.files);
		if (missing)
			return refused(
				context,
				"resend",
				`v:${variantName}'s ${missing} is missing: the API requires it`,
				[gbenchLine("resend", lab.name)],
			);
		return {
			lab: held,
			index,
			files: written.files,
			edits: {},
			ignored: [],
			without: [],
			direct: true,
			plans: [
				{
					name: variantName,
					isNew: false,
					written,
					changes: [],
					checks: false,
					free: variantName === lab.name && !lab.error,
				},
			],
		};
	}
	const read = readFiles(lab.folder, index);
	const parent = readBody(lab.folder, index.base);
	if (!parent)
		return refused(context, "resend", "the lab's recorded body is missing", [
			gbenchLine("show", `lab:${lab.name}`),
		]);
	const files = editedFiles(read.files, parent, options);
	if (typeof files === "string")
		return refused(context, "resend", files, ["gbench resend --help"]);
	let plans: PlannedVariant[] | string;
	try {
		plans = plannedVariants(
			context,
			held,
			index,
			files,
			!!options.dropThinking,
			options.without,
		);
	} catch (error) {
		if (!(error instanceof UnreadableLabFile)) throw error;
		return refused(context, "resend", error.message, [
			gbenchLine("show", `lab:${lab.name}`, "--diff"),
		]);
	}
	if (plans === "thinking")
		return refused(
			context,
			"resend",
			"an edit before a thinking block: its signature no longer holds",
			[gbenchLine("resend", lab.name, "--drop-thinking")],
		);
	if (typeof plans === "string")
		return refused(context, "resend", plans, [
			gbenchLine("show", `lab:${lab.name}`, "--diff"),
		]);
	const missingRequired = requiredMissingIn(files);
	if (missingRequired)
		return refused(
			context,
			"resend",
			`params.json's ${missingRequired} still missing: the API requires it`,
			[
				gbenchLine(
					"resend",
					lab.name,
					"--set",
					`params.json:${missingRequired}=${REQUIRED_FILLS[missingRequired]}`,
				),
			],
		);
	const emptyUser = emptyUserRefusal(context, held, files);
	if (emptyUser) return emptyUser;
	return {
		lab: held,
		index,
		files,
		edits: Object.fromEntries(
			Object.entries(files).filter(([file, text]) => read.files[file] !== text),
		),
		ignored: read.ignored,
		without: options.without ?? [],
		// D38: a body missing a required key or, written new, its user text is never sent, the baseline included
		plans: sendablePlans(held, plans),
		direct: false,
	};
}

/** What a resend would meet now (fixes#D8): the gate's read-only twin per round, nothing written. */
type SendCheck =
	| { sendable: true }
	| { sendable: false; why: string; next: string[] };

/** A send with no key from the shell running it: why, and the same command as its `next:` (key-per-send#1251). */
export const keyRefusal = (keyMissing: string, context: LabContext) => ({
	sendable: false as const,
	why: `${keyMissing}\n${KEY_HINT}`,
	next: [context.command ?? "gbench resend --help"],
});

function checkedPlans(
	context: LabContext,
	send: PreparedSend,
	n: number,
	why?: string,
): SendCheck {
	// fixes#D8, experience-fixes#D25: the key is one of the verb's own rules, checked before the gate as a send does
	// key-per-send#1251: only a resend carries a send; a lab's `next:` (no act) cannot know the shell's key
	const keyMissing = context.send ? benchKeyMissing(context.send) : undefined;
	if (keyMissing) return keyRefusal(keyMissing, context);
	for (const plan of send.plans) {
		const checked = Experiment.check(
			context,
			gatedSendOf(context, send.lab, plan, n, why),
		);
		if (!checked.go)
			return { sendable: false, why: checked.why, next: checked.next };
	}
	return { sendable: true };
}

/** Whether `gbench resend <typed>` would go now (fixes#D8): the verb's own checks, then the gate's twin; nothing written. */
export function sendCheckOf(
	context: LabContext,
	typed: string,
	n: number = TRIES_DEFAULT,
): SendCheck {
	const send = prepared(context, typed, {});
	if ("exit" in send)
		return { sendable: false, why: send.text, next: send.next };
	return checkedPlans(context, send, n);
}

/** The roles of a body's turns, in order: what a `--without` leaves to send. */
function rolesOf(body: Buffer | undefined): string {
	if (!body) return "none";
	const messages =
		(JSON.parse(body.toString("utf8")) as { messages?: { role: string }[] })
			.messages ?? [];
	return messages.map((message) => message.role).join(", ") || "none";
}

/** A new variant made from a dropped one carries its change on: said, never refused. */
const droppedStartLines = (
	context: LabContext,
	{ isNew, parent }: PlannedVariant,
): string[] =>
	isNew && parent && Experiment.isDropped(context, parent)
		? [`  starts from v:${parent}, dropped`]
		: [];

/** The files the plan's own body goes without: a lab's baseline is the recorded call, whatever was filled since. */
const withoutLines = (plan: PlannedVariant, said: string): string[] => {
	const missing = missingFiles(plan.written.files);
	return missing.length ? [`${said}: ${missing.join(", ")}`] : [];
};

/** What was filled in the folder of a lab whose baseline alone went: it is a version of its own (call-labs#D14). */
function filledHint(send: PreparedSend, sent: number): string[] {
	const left = send.plans[sent];
	const baseline = send.plans[sent - 1];
	if (!left || !baseline) return [];
	const filled = missingFiles(baseline.written.files).filter(
		(file) =>
			!(file in send.edits) && !missingFiles(left.written.files).includes(file),
	);
	return filled.length
		? [
				`hint: the original context is the recorded call, so your ${filled.join(", ")} did not go: it is v:${left.name}, sent under an agreed experiment with: ${gbenchLine("resend", send.lab.name, "--why", "filled from the code")}`,
			]
		: [];
}

function dryAnswer(
	context: LabContext,
	send: PreparedSend,
	n: number,
	why: string | undefined,
): VerbAnswer {
	const lines = send.plans.flatMap((plan) => [
		`would send v:${plan.name}${plan.isNew ? " (new)" : ""}${plan.parent ? ` from ${plan.parent}` : ""}  ${n} samples  body ${plan.written.body.length} bytes`,
		...droppedStartLines(context, plan),
		...plan.changes.map((change) => `  ${change.file}  ${change.change}`),
		...withoutLines(plan, "would send without"),
	]);
	const checked = checkedPlans(context, send, n, why);
	// fixes#D8: sendable, the CLI prints the line as typed minus --dry; refused, the gate's own next:
	return labAnswer(
		context,
		send.lab.name,
		[
			...lines,
			...(send.without.length
				? [
						`would drop: ${send.without.join(", ")}`,
						`messages: ${rolesOf(send.plans.at(-1)?.written.body)}`,
					]
				: []),
			"dry: nothing sent, the files left as they were, no cost",
			...(checked.sendable ? [] : [`would be refused: ${checked.why}`]),
		].join("\n"),
		checked.sendable ? [] : checked.next,
		EXIT.done,
		{
			dry: true,
			sendable: checked.sendable,
			variants: send.plans.map((plan) => plan.name),
		},
	);
}

/** `--n` outside 1–20: refused, its `next:` the default. */
export function nRefusal(
	context: LabContext,
	typed: string,
	n: number | undefined,
): VerbAnswer | undefined {
	if (n === undefined || (Number.isInteger(n) && n >= 1 && n <= TRIES_MOST))
		return undefined;
	return refused(context, "resend", `--n takes 1 to ${TRIES_MOST}, not ${n}`, [
		gbenchLine("resend", typed, "--n", String(TRIES_DEFAULT)),
	]);
}

/** One planned variant sent as a round: stored when new, made the lab's base, its match checked on its answer. */
export function launchedPlan(
	context: LabContext,
	send: PreparedSend,
	plan: PlannedVariant,
	n: number,
	experiment: number | undefined,
	why: string | undefined,
	inRoom = false,
): { round: number; done: Promise<RoundOutcome> } {
	const lab = send.lab;
	why = plan.why ?? why;
	// ideas-and-judge#1265: a re-imported variant takes the why of its first send, the gate passed
	if (!plan.isNew && why && triesOfVariant(context, plan.name) === 0)
		context.records.variants.update(plan.name, { why });
	if (plan.isNew) {
		storeVariant(lab.folder, plan.name, plan.written);
		// on record already when a write below failed the time before
		if (!context.records.variants.get(plan.name))
			context.records.variants.add({
				name: plan.name,
				lab: lab.name,
				...(plan.parent ? { parent: plan.parent } : {}),
				snapshot: snapshotOf(plan.written.files),
				...(why ? { why } : {}),
				changes: plan.changes,
				request: JSON.parse(plan.written.body.toString("utf8")) as unknown,
			});
	}
	if (!send.direct) writeIndex(lab.folder, { ...send.index, base: plan.name });
	const round = sentRound(context, {
		lab: lab.name,
		variant: plan.name,
		body: plan.written.body.toString("utf8"),
		n,
		version: ANTHROPIC_VERSION_OF[send.index.language],
		betas: betasOf(plan.written.files),
		model: modelOf(plan.written),
		kind: "try",
		inRoom,
		...(experiment === undefined ? {} : { experiment }),
	});
	const done = round.done.then((outcome) => {
		if (plan.checks) {
			const match = matchOf(context, lab, outcome);
			if (match)
				context.records.variants.update(plan.name, {
					match,
					matchBy: tryAddress(plan.name, outcome.tries[0]?.n ?? 1),
				});
		}
		return outcome;
	});
	return { round: round.round, done };
}

/** `gbench resend <lab|v:variant>`. */
export async function sentLab(
	context: LabContext,
	typed: string,
	options: SendOptions,
): Promise<VerbAnswer> {
	const n = options.n ?? TRIES_DEFAULT;
	const nRefused = nRefusal(context, typed, options.n);
	if (nRefused) return nRefused;
	const send = prepared(context, typed, options);
	if ("exit" in send) return send;
	if (options.dry) return dryAnswer(context, send, n, options.why);
	const keyMissing = benchKeyMissing(context.send);
	if (keyMissing) {
		const { why, next } = keyRefusal(keyMissing, context);
		return refused(context, "resend", why, next);
	}
	const lab = send.lab;
	const lines: string[] = [];
	const bound = boundOf(context);
	const outcomes: { plan: PlannedVariant; done: Promise<RoundOutcome> }[] = [];
	let refusal: VerbAnswer | undefined;
	for (const plan of send.plans) {
		// experiments#D12, #D15: every round asks the gate; a refused one writes no variant
		const gated = Experiment.gate(
			context,
			gatedSendOf(context, lab, plan, n, options.why),
		);
		if (!gated.go) {
			refusal = gateRefusal(context, lab.name, gated);
			break;
		}
		// the edits are the last plan's: written once it goes, so a refused send leaves the files as they were
		if (plan === send.plans.at(-1)) writeFiles(lab.folder, send.edits);
		const { done } = launchedPlan(
			context,
			send,
			plan,
			n,
			gated.experiment,
			options.why,
		);
		outcomes.push({ plan, done });
		// a baseline's answer comes before its changed variant is sent
		await Promise.race([done, bound]);
	}
	const settled = await Promise.race([
		Promise.all(outcomes.map((each) => each.done)),
		bound,
	]);
	const ended = Array.isArray(settled);
	for (const [index, { plan }] of outcomes.entries()) {
		const outcome = ended ? settled[index] : undefined;
		const variant = context.records.variants.get(plan.name);
		lines.push(
			`v:${plan.name}${(plan.parent ?? variant?.parent) ? `  from ${plan.parent ?? variant?.parent}` : lab.error ? "  from the failed call" : "  (original context)"}  round ${outcome?.round ?? "?"}  ${n} samples${options.why && plan.isNew ? `  why: ${options.why}` : ""}`,
			...droppedStartLines(context, plan),
			...plan.changes.map(
				(change) => `  changed ${change.file}  ${change.change}`,
			),
			...roundLines(plan.name, outcome, n),
			...(variant?.match ? [`match: ${matchWordsOf(variant.match)}`] : []),
			...withoutLines(plan, "sent without"),
		);
	}
	const after = context.records.labs.get(lab.name) ?? lab;
	if (outcomes.length)
		lines.push(
			...(send.without.length ? [`dropped: ${send.without.join(", ")}`] : []),
			...(send.ignored.length ? [`ignored: ${send.ignored.join(", ")}`] : []),
			`spent ${spentText(
				after.spent,
				outcomes.flatMap(({ plan }) => unknownCosts(context, plan.name)).length,
			)} on the lab`,
			...(Experiment.spendLine(context) ?? []),
		);
	const last = outcomes.at(-1)?.plan.name ?? lab.name;
	// D35 (5): what was sent is an act, whatever its tries answered
	const acted = outcomes.length ? ({ acted: true } as const) : {};
	if (refusal)
		return {
			...refusal,
			...acted,
			text: [...lines, ...filledHint(send, outcomes.length), refusal.text].join(
				"\n",
			),
		};
	if (!ended)
		return sentAnswer(
			context,
			lab.name,
			[...lines, "past 90 s: the samples go on in the background"].join("\n"),
			[gbenchLine("show", `v:${last}`)],
			EXIT.stillRunning,
			{ variants: outcomes.map((each) => each.plan.name) },
		);
	const answered = settled.some((outcome) =>
		outcome.tries.some(
			(each) => each.answer.status === 200 && !each.answer.error,
		),
	);
	return sentAnswer(
		context,
		lab.name,
		lines.join("\n"),
		[
			gbenchLine("show", `v:${last}`),
			gbenchLine("show", `lab:${lab.name}`, "--diff"),
		],
		answered ? EXIT.done : EXIT.failed,
		{ variants: outcomes.map((each) => each.plan.name) },
	);
}

/** The resend's one bound (call-labs#D17): every wait of it ends by then. */
export function boundOf(context: LabContext): Promise<"bound"> {
	return new Promise((resolve) => {
		const timer = setTimeout(
			() => resolve("bound"),
			context.boundMs ?? RESEND_BOUND_MS,
		);
		timer.unref?.();
	});
}

export const modelOf = (written: WrittenBody): string | null =>
	Cost.modelOf(JSON.parse(written.body.toString("utf8")));

/** `gbench resend v:<variant>/t:<n> --ask '<question>'` (call-labs#D21). */
export async function askedTry(
	context: LabContext,
	typed: string,
	question: string,
): Promise<VerbAnswer> {
	const address = labAddressOf(typed);
	if (address?.kind !== "try")
		return refused(
			context,
			"resend",
			`--ask takes a try, v:<variant>/t:<n>, not ${typed}`,
			["gbench resend --help"],
		);
	const variant = context.records.variants.get(address.variant);
	const lab = variant ? context.records.labs.get(variant.lab) : undefined;
	const asked = context.records.tries
		.ofVariant(address.variant)
		.find((each) => each.kind === "try" && each.n === address.n);
	const written = lab ? readBody(lab.folder, address.variant) : undefined;
	if (!variant || !lab || !asked || !written)
		return refused(context, "resend", `no try ${typed}`, [
			gbenchLine("show", `v:${address.variant}`),
		]);
	if (asked.status !== "answered")
		return refused(
			context,
			"resend",
			`${typed} did not answer: nothing to ask`,
			[gbenchLine("show", typed)],
		);
	const gated = Experiment.gate(context, {
		...Experiment.ideaFacts(context, address.variant),
		kind: "ask",
		inFlight: dollarsInFlight(context.records),
		...unpricedIn(context, written),
	});
	if (!gated.go) return gateRefusal(context, lab.name, gated);
	const keyMissing = benchKeyMissing(context.send);
	if (keyMissing) {
		const { why, next } = keyRefusal(keyMissing, context);
		return refused(context, "resend", why, next);
	}
	const { body, dropped } = askBodyOf(written, asked.response, question);
	const index = readIndex(lab.folder);
	const round = sentRound(context, {
		lab: lab.name,
		variant: address.variant,
		body,
		n: 1,
		version: ANTHROPIC_VERSION_OF[index.language],
		betas: betasOf(written.files),
		model: modelOf(written),
		kind: "ask",
		question,
		askedN: address.n,
		...(gated.experiment === undefined ? {} : { experiment: gated.experiment }),
	});
	const settled = await Promise.race([round.done, boundOf(context)]);
	const k = context.records.tries
		.ofVariant(address.variant)
		.filter((each) => each.kind === "ask" && each.n === address.n).length;
	const askAddress = `${typed}/ask:${k}`;
	if (settled === "bound")
		return sentAnswer(
			context,
			lab.name,
			"past 90 s: the ask goes on in the background",
			[gbenchLine("show", askAddress)],
			EXIT.stillRunning,
			{},
		);
	const outcome = settled.tries[0];
	const ok = outcome && outcome.answer.status === 200 && !outcome.answer.error;
	return sentAnswer(
		context,
		lab.name,
		[
			`${askAddress}  asked ${typed}: ${question}`,
			`sent: the try's request, its answer as an assistant turn, the question as a user turn${dropped.length ? `; dropped: ${dropped.join(", ")}` : ""}`,
			ok
				? `answer (${outcome.cost === null ? "cost —" : moneyText(outcome.cost)}):\n${answerText(outcome.answer.message)}`
				: `failed: ${outcome?.answer.status} ${outcome?.answer.error?.message ?? ""}`,
		].join("\n"),
		[gbenchLine("show", askAddress)],
		ok ? EXIT.done : EXIT.failed,
		{ ask: askAddress },
	);
}

/** The try's request, its answer as an assistant turn, the question as a user turn; tool_choice and format dropped. */
export function askBodyOf(
	written: WrittenBody,
	response: unknown,
	question: string,
): { body: string; dropped: string[] } {
	const request = JSON.parse(written.body.toString("utf8")) as Record<
		string,
		unknown
	>;
	const content = ((response as { content?: unknown[] })?.content ?? []) as {
		type?: string;
		id?: string;
	}[];
	const answers = content
		.filter((block) => block.type === "tool_use")
		.map((block) => ({
			type: "tool_result",
			tool_use_id: block.id,
			content: ASKED_INSTEAD,
		}));
	const dropped: string[] = [];
	if ("tool_choice" in request) {
		delete request.tool_choice;
		dropped.push("tool_choice");
	}
	const output = request.output_config as Record<string, unknown> | undefined;
	if (output && "format" in output) {
		delete output.format;
		dropped.push("the format");
	}
	if (answers.length)
		dropped.push(`${answers.length} tool_use answered "${ASKED_INSTEAD}"`);
	request.messages = [
		...((request.messages as unknown[]) ?? []),
		{ role: "assistant", content },
		{ role: "user", content: [...answers, { type: "text", text: question }] },
	];
	return { body: JSON.stringify(request), dropped };
}
