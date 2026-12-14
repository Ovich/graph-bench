// The read API's labs (call-labs#D25, #D26): the project's labs, one lab whole (its variants, rounds, tries and
// the agent's reads), a variant's blocks with their change against its parent, and the labs opened from a call.
import type {
	CallCapture,
	CallLab,
	LabBlock,
	LabContext as LabContextAnswer,
	LabDetail,
	LabList,
	LabParameterChange,
	LabRound,
	LabSummary,
	LabTry,
	MatchVerdict,
	TryGrade,
} from "@graph-bench/contracts";
import { ChatUsage } from "@graph-bench/langgraph";
import { Capture } from "../capture";
import { Experiment } from "../experiment";
import type { LabRecord, TryRecord } from "../records";
import {
	CAPTURE_FOR_EXACT_LAB,
	FORMAT_FILE,
	MISSING_IN_REQUEST,
	MISSING_IN_STATE,
	MISSING_IN_STREAM,
	PARAMS_FILE,
	TOOLS_FILE,
} from "./consts";
import { tryAddress, variantAddress } from "./lab-addresses";
import type { LabReadContext } from "./lab-context";
import {
	changeKindOf,
	fileOfSpan,
	missingFiles,
	type WrittenBody,
} from "./lab-files";
import { readBody, readIndex } from "./lab-folder";
import { answerText, askBodyOf, nothingToCompare } from "./lab-sending";
import { topLevelValues } from "./request-body";

/** A lab's latest match verdict (call-labs#D16): its newest variant that has one; opened from a variant, it never has. */
export function latestMatchOf(
	context: LabReadContext,
	lab: LabRecord,
): MatchVerdict | undefined {
	return (
		context.records.variants
			.ofLab(lab.name)
			.map((variant) => variant.match)
			.filter((match) => match !== undefined)
			.at(-1) ??
		(lab.source.from === "variant" ? nothingToCompare(lab) : undefined)
	);
}

/** The lab's source call's capture kind, when its folder says one (field-019#D4). */
function captureOf(lab: LabRecord): CallCapture | undefined {
	try {
		return readIndex(lab.folder).capture;
	} catch {
		return undefined;
	}
}

/**
 * The lab's own note (a lab opened from a call the hook did not see says it is approximate), when its folder has one;
 * a rebuilt lab whose server has capture off now ends it with the way to an exact one (field-019#D3, D4, US4).
 */
function noteOf(context: LabReadContext, lab: LabRecord): string | undefined {
	try {
		const { note, capture } = readIndex(lab.folder);
		const rebuilt = capture === "stream" || capture === "state";
		return note &&
			rebuilt &&
			lab.source.from === "call" &&
			Capture.isOffFor(context.records, lab.source.graphId)
			? `${note} · ${CAPTURE_FOR_EXACT_LAB}`
			: note;
	} catch {
		return undefined;
	}
}

function summaryOf(context: LabReadContext, lab: LabRecord): LabSummary {
	const variants = context.records.variants.ofLab(lab.name);
	const rounds = new Set(
		variants.flatMap((variant) =>
			context.records.tries
				.ofVariant(variant.name)
				.map((each) => `${variant.name}:${each.round}`),
		),
	);
	const match = latestMatchOf(context, lab);
	const note = noteOf(context, lab);
	return {
		name: lab.name,
		address: `lab:${lab.name}`,
		source: lab.source,
		created: lab.created,
		spent: lab.spent,
		...(match ? { match } : {}),
		...(lab.error ? { error: lab.error } : {}),
		...(note ? { note } : {}),
		...(captureOf(lab) ? { capture: captureOf(lab) } : {}),
		variantCount: variants.length,
		roundCount: rounds.size,
	};
}

/** `GET /api/labs`, newest first. */
export function labList(context: LabReadContext): LabList {
	return {
		labs: context.records.labs.list().map((lab) => summaryOf(context, lab)),
	};
}

const isoOf = (ms: number | undefined) =>
	ms === undefined ? undefined : new Date(ms).toISOString();

function tryOf(
	each: TryRecord,
	k: number | undefined,
	grades: TryGrade[] | undefined,
	told: Pick<LabTry, "call" | "readBy">,
): LabTry {
	const usage =
		each.usage === undefined ? undefined : ChatUsage.ofProvider(each.usage);
	const sentAt = isoOf(each.sentMs);
	return {
		address:
			each.kind === "ask"
				? `${tryAddress(each.variant, each.n)}/ask:${k ?? 1}`
				: tryAddress(each.variant, each.n),
		n: each.n,
		kind: each.kind,
		...(each.question ? { question: each.question } : {}),
		status: each.status,
		...(sentAt ? { sentAt } : {}),
		...(each.firstContentMs && each.sentMs
			? { firstContentMs: each.firstContentMs - each.sentMs }
			: {}),
		...(each.endedMs && each.sentMs
			? { tookMs: each.endedMs - each.sentMs }
			: {}),
		...(each.response === undefined
			? {}
			: { reply: answerText(each.response), response: each.response }),
		...(usage ? { usage } : {}),
		cost: each.cost ?? null,
		...(each.error ? { error: each.error } : {}),
		...(grades ? { grades } : {}),
		...told,
	};
}

function roundsOf(context: LabReadContext, variant: string): LabRound[] {
	const tries = context.records.tries.ofVariant(variant);
	const marks = Experiment.triesGrades(context, variant, tries);
	const readBy = context.records.comparisons.readBy();
	const under = context.records.tries.experimentOf(variant);
	const experiment = under && context.records.experiments.get(under);
	const version =
		experiment && Experiment.version(context, experiment, variant);
	const calls = version
		? Experiment.calls(context, experiment, version.key)
		: undefined;
	const toldOf = (n: number) => {
		const call = calls?.get(`${variant}/${n}`)?.call;
		const read = readBy.get(tryAddress(variant, n));
		return { ...(call ? { call } : {}), ...(read ? { readBy: read } : {}) };
	};
	const asks = new Map<number, number>();
	const byRound = new Map<number, LabTry[]>();
	const kinds = new Map<number, TryRecord>();
	for (const each of tries) {
		const k = each.kind === "ask" ? (asks.get(each.n) ?? 0) + 1 : undefined;
		if (k !== undefined) asks.set(each.n, k);
		byRound.set(each.round, [
			...(byRound.get(each.round) ?? []),
			each.kind === "try"
				? tryOf(each, k, marks.get(each.n), toldOf(each.n))
				: tryOf(each, k, undefined, {}),
		]);
		if (!kinds.has(each.round)) kinds.set(each.round, each);
	}
	return [...byRound].map(([round, roundTries]) => {
		const priced = roundTries.filter((each) => each.cost !== null);
		const first = kinds.get(round);
		return {
			variant,
			round,
			kind: first?.kind ?? "try",
			at: isoOf(first?.sentMs) ?? "",
			tries: roundTries,
			cost: priced.length
				? priced.reduce((sum, each) => sum + (each.cost ?? 0), 0)
				: null,
		};
	});
}

/** `GET /api/labs/:name`. */
export function labDetail(
	context: LabReadContext,
	name: string,
): LabDetail | null {
	const lab = context.records.labs.get(name);
	if (!lab) return null;
	const variants = context.records.variants.ofLab(name);
	const recorded = readBody(lab.folder, null);
	const model = recorded ? topLevelValues(recorded.body).model : undefined;
	return {
		...summaryOf(context, lab),
		...(typeof model === "string" ? { model } : {}),
		variants: variants.map((variant) => ({
			name: variant.name,
			address: variantAddress(variant.name),
			...(variant.parent ? { parent: variant.parent } : {}),
			...(variant.why ? { why: variant.why } : {}),
			changes: variant.changes,
			...(variant.match ? { match: variant.match } : {}),
			created: variant.created,
		})),
		rounds: variants
			.flatMap((variant) => roundsOf(context, variant.name))
			.sort((left, right) => left.at.localeCompare(right.at)),
		reads: variants.flatMap((variant) =>
			context.records.reads.ofVariant(variant.name),
		),
	};
}

function blocksOf(
	written: WrittenBody,
	parent: WrittenBody | undefined,
): LabBlock[] {
	return written.spans.map((span) => {
		const file = fileOfSpan(span);
		const text = written.files[file] ?? "";
		const before = parent?.files[file];
		const changed = parent !== undefined && before !== text;
		const type = (
			["text", "thinking", "tool_use", "tool_result"] as const
		).find((known) => known === span.type);
		return {
			address: span.address,
			role: span.role,
			type: type ?? "json",
			chars: text.length,
			cacheControl: false,
			text,
			...(changed
				? { change: changeKindOf(before ?? "", text), parentText: before ?? "" }
				: {}),
		};
	});
}

/**
 * The lab's own files beside its blocks (call-labs#D22, #D26, v2-F3, v2-F10): `tools.json` and `format.json`, each
 * drawn as a block named by its file only when changed against the parent, its change the kind `--diff` gives;
 * `params.json` never (its keys are the Parameters card's, PD96: the page never shows the lab's working files).
 */
export function fileBlocksOf(
	written: WrittenBody,
	parent: WrittenBody | undefined,
): LabBlock[] {
	return [TOOLS_FILE, FORMAT_FILE].flatMap((file): LabBlock[] => {
		const text = written.files[file];
		if (text === undefined) return [];
		const before = parent?.files[file];
		const changed = parent !== undefined && before !== text;
		if (!changed) return [];
		const change = changeKindOf(before ?? "", text);
		return [
			{
				address: file,
				file,
				role: "system",
				type: "json",
				chars: text.length,
				cacheControl: false,
				text,
				change,
				// a fill has no parent text: the request never held the placeholder (D32)
				...(change === "fill" ? {} : { parentText: before ?? "" }),
			},
		];
	});
}

/** `params.json`'s keys with a value, a "missing" marker counted as no value. */
function parameterValuesOf(
	body: WrittenBody | undefined,
): Record<string, unknown> {
	let values: Record<string, unknown> = {};
	try {
		values = JSON.parse(body?.files[PARAMS_FILE] ?? "{}");
	} catch {
		return {};
	}
	return Object.fromEntries(
		Object.entries(values).filter(
			([, value]) =>
				value !== MISSING_IN_STREAM &&
				value !== MISSING_IN_STATE &&
				value !== MISSING_IN_REQUEST,
		),
	);
}

/** Each parameter changed against the parent (v2-F12): `params.json` read as keys, never drawn as a file (PD96). */
export function parameterChangesOf(
	written: WrittenBody,
	parent: WrittenBody | undefined,
): LabParameterChange[] {
	if (!parent) return [];
	const before = parameterValuesOf(parent);
	const after = parameterValuesOf(written);
	const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
	return keys.flatMap((key) =>
		JSON.stringify(before[key]) === JSON.stringify(after[key])
			? []
			: [
					{
						key,
						...(key in before ? { before: before[key] } : {}),
						...(key in after ? { after: after[key] } : {}),
					},
				],
	);
}

/** A body as the client sends it: `"stream":true,` right after its opening brace (call-labs#D10). */
const asSent = (body: string): unknown =>
	JSON.parse(body.startsWith("{") ? `{"stream":true,${body.slice(1)}` : body);

/** An ask's round's body (call-labs#D21): rebuilt from the asked try's answer and the question, as it was sent. */
function askSentOf(
	context: LabReadContext,
	variantName: string,
	written: WrittenBody,
	round: number,
): unknown {
	const tries = context.records.tries.ofVariant(variantName);
	const ask = tries.find((each) => each.round === round && each.kind === "ask");
	if (!ask) return undefined;
	const asked = tries.findLast(
		(each) => each.kind === "try" && each.n === ask.n && each.round < round,
	);
	return asSent(askBodyOf(written, asked?.response, ask.question ?? "").body);
}

/** `GET /api/labs/:name/variants/:variant/context[?round=<r>]`. */
export function variantContext(
	context: LabReadContext,
	name: string,
	variantName: string,
	round?: number,
	/** Read its changes against this variant, of any lab, not the one it was made from. */
	against?: string,
): LabContextAnswer | null {
	const lab = context.records.labs.get(name);
	const variant = context.records.variants.get(variantName);
	if (!lab || !variant || variant.lab !== name) return null;
	const written = readBody(lab.folder, variantName);
	if (!written) return null;
	const from = against ?? variant.parent;
	const parentVariant = from ? context.records.variants.get(from) : undefined;
	const parentLab = parentVariant
		? context.records.labs.get(parentVariant.lab)
		: undefined;
	// call-labs#D14: a failed call's first variant has the call as its parent: its recorded body.
	const parent =
		parentLab && parentVariant
			? readBody(parentLab.folder, parentVariant.name)
			: (lab.error && variantName === lab.name) ||
					// D38: a lab whose baseline was never sent diffs its first variant against its recorded body, as --diff does
					(variant.parent === lab.name && !parentVariant)
				? readBody(lab.folder, null)
				: undefined;
	const {
		system: _system,
		messages: _messages,
		tools: _tools,
		...parameters
	} = topLevelValues(written.body);
	return {
		variant: variantName,
		...(from ? { parent: from } : {}),
		parameters,
		missing: missingFiles(written.files),
		blocks: [...fileBlocksOf(written, parent), ...blocksOf(written, parent)],
		parameterChanges: parameterChangesOf(written, parent),
		sent:
			(round !== undefined &&
				askSentOf(context, variantName, written, round)) ||
			asSent(written.body.toString("utf8")),
	};
}

/** `CallDetail.labs` (call-labs#D25, #D27): the labs opened from a call, their latest match. */
export function labsOfCall(
	context: LabReadContext,
	call: { graphId: string; run: string; n: number },
): CallLab[] {
	const address = `${call.graphId}/${call.run}/${String(call.n).padStart(4, "0")}`;
	return context.records.labs
		.list()
		.filter(
			(lab) => lab.source.from === "call" && lab.source.address === address,
		)
		.map((lab) => {
			const match = latestMatchOf(context, lab);
			return { name: lab.name, ...(match ? { match } : {}) };
		});
}

type SentBlock = { type?: string; text?: string; content?: unknown } & Record<
	string,
	unknown
>;

const blockText = (block: SentBlock): string => {
	if (typeof block.text === "string") return block.text;
	if (block.type === "tool_use")
		return `${block.name} ${JSON.stringify(block.input)}`;
	if (block.type === "tool_result") return contentText(block.content);
	// the model's own thinking is no fact of the case
	return block.type?.includes("thinking") ? "" : `(${block.type})`;
};
const contentText = (content: unknown): string =>
	typeof content === "string"
		? content
		: Array.isArray(content)
			? content.map(blockText).filter(Boolean).join("\n")
			: "";

/** The messages a variant's request holds, as text, oldest first; none when its body is gone. */
export function messagesSent(
	context: LabReadContext,
	name: string,
): { role: string; text: string }[] {
	const variant = context.records.variants.get(name);
	const lab = variant && context.records.labs.get(variant.lab);
	const body = lab && readBody(lab.folder, name)?.body.toString("utf8");
	const { messages = [] } = JSON.parse(body ?? "{}") as {
		messages?: { role: string; content: unknown }[];
	};
	return messages.map(({ role, content }) => ({
		role,
		text: contentText(content),
	}));
}
