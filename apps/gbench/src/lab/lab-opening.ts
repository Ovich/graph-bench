// `gbench lab` (call-labs#D2, #D12, #D14, #D24, #D34): a call rebuilt from its stream and written as a lab's
// files; a lab from a variant's files; a lab written new, or from a call's model and max_tokens.
import { existsSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import {
	type CallCapture,
	EXIT,
	type LabSource,
	type VerbAnswer,
} from "@graph-bench/contracts";
import {
	type ChatLanguage,
	ChatRequest,
	type Message,
	type Span,
} from "@graph-bench/langgraph";
import { CallReading, type CapturedCall, labelsOfCall } from "../calls/reading";
import { Capture } from "../capture";
import { Cost, callCostText } from "../cost";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import { type CallRecord, latestRunOf, type RunRow } from "../records";
import {
	CAPTURE_FOR_EXACT_LAB,
	DECODED_LOSSES,
	LAB_FROM_STATE,
	LAB_FROM_STREAM,
	MISSING_IN_NEW_LAB,
	MISSING_IN_REQUEST,
	MISSING_IN_STATE,
	MISSING_IN_STREAM,
	NEW_LAB_MAX_TOKENS,
	NEW_LAB_MODEL,
	NEW_LAB_USER_FILE,
	newLabDefaultsLine,
} from "./consts";
import type { LabContext, LabReadContext } from "./lab-context";
import {
	filesOfBody,
	missingFiles,
	missingParams,
	type WrittenBody,
} from "./lab-files";
import {
	labFolderOf,
	readBody,
	readFiles,
	readIndex,
	writeLab,
} from "./lab-folder";
import { reimported, requestBodyOf, writtenOfRequest } from "./lab-reimport";
import { fromReplay, REPLAY_CALL_FORM } from "./lab-replay";
import {
	acceptedLabNameNear,
	type CallAddress,
	callAddressOf,
	callNumber,
	labAddressOf,
	labNameRefusal,
} from "./reading/lab-addresses";

/** A call the records hold, its run and graph language. */
export interface FoundCall {
	address: string;
	run: RunRow;
	/** The call as read: the stream's record, overlaid by its capture when the hook saw it. */
	call: CallRecord;
	/** What the hook captured of it; its request bytes are the lab's start. */
	captured?: CapturedCall;
	language: ChatLanguage;
}

/** `research_py/r1/0004` (or `@last` for the run) → the call the records hold, or why not. */
export function foundCall(
	context: LabReadContext,
	address: CallAddress,
): FoundCall | string {
	const run =
		address.run === "@last"
			? latestRunOf(context, address.graphId)
			: context.records.runs.get({
					graphId: address.graphId,
					name: address.run,
				});
	if (!run) return `no run ${address.graphId}/${address.run}`;
	const read = CallReading.read(context.records, run).find(
		(each) => each.record.kind === "model" && each.record.n === address.n,
	);
	const call = read?.record;
	const callText = `${address.graphId}/${run.name}/${callNumber(address.n)}`;
	if (!call) return `no model call ${callText}`;
	const language =
		context.records.graphs.languageOf(address.graphId) === "js"
			? "js"
			: "python";
	return {
		address: callText,
		run,
		call,
		...(read?.captured ? { captured: read.captured } : {}),
		language,
	};
}

/** The call's params as the stream carried them (G3-D14). */
function paramsOf(call: CallRecord) {
	const params = (call.params ?? {}) as {
		model?: string | null;
		maxTokens?: number | null;
		temperature?: number | null;
	};
	return {
		model: params.model ?? call.model ?? "",
		maxTokens: params.maxTokens ?? null,
		temperature: params.temperature ?? null,
	};
}

/** The call's request rebuilt (call-labs#D11, #D34): from its raw input, else from its decoded messages, said. */
export function rebuiltOf(
	found: FoundCall,
):
	| { written: WrittenBody; note?: string; capture?: CallCapture; exact?: true }
	| undefined {
	const { call, language } = found;
	const sent = found.captured?.last.requestBody;
	if (sent) {
		// capture-hook#D9: the bytes as sent are the lab's recorded body, each block found in them where it is
		return {
			written: writtenOfRequest(Buffer.from(sent)),
			exact: true,
			capture: "exact",
		};
	}
	const raw = Array.isArray(call.rawInput) ? call.rawInput : undefined;
	const decoded = Array.isArray(call.context)
		? (call.context as Message[])
		: [];
	if (!raw && (call.source === "state" || decoded.length === 0))
		return undefined;
	const capture = call.source === "state" ? "state" : "stream";
	const lacksWords = capture === "state" ? LAB_FROM_STATE : LAB_FROM_STREAM;
	const rebuilt = raw
		? ChatRequest.anthropicBodyOf(raw, paramsOf(call), language)
		: ChatRequest.anthropicBodyOfDecoded(decoded, paramsOf(call), language);
	const body = Buffer.from(rebuilt.body, "utf8");
	const spanned = { body, spans: rebuilt.spans };
	return {
		written: { ...spanned, files: filesOfBody(spanned) },
		note: raw ? lacksWords : `${lacksWords}; ${DECODED_LOSSES}`,
		capture,
	};
}

const sizeText = (bytes: number): string =>
	bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} kB`;

/** The words a missing part's file holds: `missing: not in the stream`, or `…in the request` for a captured call's. */
function markerOf(text: string | undefined): string {
	try {
		return String(JSON.parse(text ?? ""));
	} catch {
		return MISSING_IN_STREAM;
	}
}

/** The folder's files, each with its size, "missing" marked (US1). */
export function filesLines(folder: string, written: WrittenBody): string[] {
	const { files } = readFiles(folder, readIndex(folder));
	const missing = missingFiles(files);
	return Object.keys(written.files).map((file) => {
		if (missing.includes(file)) return `  ${file}  ${markerOf(files[file])}`;
		const path = join(folder, file);
		return `  ${file}  ${existsSync(path) ? sizeText(statSync(path).size) : "deleted"}`;
	});
}

/** The hint naming what the agent fills from the project's code (call-labs#D2). */
export function fillHint(files: WrittenBody["files"]): string | undefined {
	// a captured request's absent parts were not sent: nothing for the project's code to fill
	if (Object.values(files).some((text) => text.includes(MISSING_IN_REQUEST)))
		return undefined;
	const missing = missingFiles(files);
	const params = missingParams(files);
	const parts = [
		...missing,
		...(params.length
			? [
					`params.json (${params.map((key) => key.replace("output_config.", "")).join(", ")})`,
				]
			: []),
	];
	if (Object.values(files).some((text) => text.includes(MISSING_IN_NEW_LAB)))
		return newLabHint(files, parts);
	return parts.length
		? `hint: fill from the project's code: ${parts.join(", ")}`
		: undefined;
}

/** A lab written new's hint (V5-m7): its user turn until written, then the parts only a call that needs them fills. */
function newLabHint(files: WrittenBody["files"], parts: string[]): string {
	const userTurn = files[NEW_LAB_USER_FILE]?.trim()
		? ""
		: ` needs its user turn: write ${NEW_LAB_USER_FILE};`;
	return `hint: a lab written new${userTurn || ":"} ${parts.join(", ")} only if the call needs them`;
}

export function nameRefusal(
	context: LabContext,
	name: string,
): string | undefined {
	return labNameRefusal(
		name,
		graphIdsOf(context),
		context.records.variants.takenNames(),
	);
}

const graphIdsOf = (context: LabContext): string[] =>
	context.records.graphs.list().map((graph) => graph.graphId);

/** A lab made on disk and in the records, then said (US1). */
export function madeLab(
	context: LabContext,
	name: string,
	source: LabSource,
	written: WrittenBody,
	options: {
		language: ChatLanguage;
		note?: string;
		capture?: CallCapture;
		/** Said after the note, when the call's server has capture off now (field-019#D4). */
		captureHint?: string;
		error?: string;
		exact?: boolean;
	},
	head: string,
): VerbAnswer {
	const folder = labFolderOf(context.records.project.recordsFolder, name);
	writeLab(folder, written, {
		language: options.language,
		...(options.note ? { note: options.note } : {}),
		...(options.capture ? { capture: options.capture } : {}),
	});
	context.records.labs.create({
		name,
		source,
		folder,
		...(options.error ? { error: options.error } : {}),
	});
	const hint = options.exact ? undefined : fillHint(written.files);
	const lines = [
		head,
		...(options.error
			? [
					`the call failed: ${options.error}`,
					"no original context: change its files, then resend",
				]
			: []),
		...(options.note ? [options.note] : []),
		...(options.captureHint ? [options.captureHint] : []),
		`folder: ${folder}`,
		"files:",
		...filesLines(folder, written),
		...(hint ? [hint] : []),
	];
	return {
		...answerOf(
			context,
			"lab",
			lines.join("\n"),
			// fixes#D8, D10: the resend line is the lab family's helper's, added by the verb (lab/index.ts)
			[gbenchLine("show", `lab:${name}`)],
			EXIT.done,
			{ lab: name, folder, files: Object.keys(written.files), source },
		),
		address: `gbench://${context.records.project.name}/lab:${name}`,
		// D35 (5): a lab written is an act, its place the lab
		acted: true,
	};
}

function fromCall(
	context: LabContext,
	typed: string,
	name: string,
): VerbAnswer {
	const address = callAddressOf(typed);
	if (!address || address.block)
		return refused(
			context,
			"lab",
			`${typed} is not a call: give <graph_id>/<run>/<call>, ${REPLAY_CALL_FORM} or v:<variant>`,
			["gbench lab --help"],
		);
	const found = foundCall(context, address);
	if (typeof found === "string")
		return refused(context, "lab", found, [
			gbenchLine("show", address.graphId),
		]);
	const rebuilt = rebuiltOf(found);
	if (!rebuilt) return notInState(context, found, name);
	return madeLab(
		context,
		name,
		{
			from: "call",
			address: found.address,
			graphId: address.graphId,
			node: found.call.node,
			n: address.n,
			...labelOfCall(found.call.params),
		},
		rebuilt.written,
		{
			language: found.language,
			...(rebuilt.note ? { note: rebuilt.note } : {}),
			...(rebuilt.capture ? { capture: rebuilt.capture } : {}),
			...(rebuilt.note && Capture.isOffFor(context.records, address.graphId)
				? { captureHint: CAPTURE_FOR_EXACT_LAB }
				: {}),
			...(rebuilt.exact ? { exact: true } : {}),
			...(found.call.state === "failed"
				? { error: found.call.error ?? "the call failed" }
				: {}),
		},
		`lab ${name}  from ${found.address} (${found.call.node})  ${found.call.model ?? ""}`.trimEnd(),
	);
}

/** An outside run's call (call-labs#D24): what its state carries, and the lab to write by hand. */
function notInState(
	context: LabContext,
	found: FoundCall,
	name: string,
): VerbAnswer {
	// call-labs#D24, §6: opened as far as the state carries it, its answer and usage read as `show` reads them
	const detail = CallReading.detail(context, found.run, found.call.n ?? 0);
	const first = detail?.response[0];
	const answer = first
		? `${first.address}  ${first.type}  ${first.text.split("\n")[0] ?? ""}`
		: "—";
	const usage = detail
		? [
				`usage: in ${detail.row.inputTokens ?? "—"}  out ${detail.row.outputTokens ?? "—"}  cost ${callCostText(Cost.ofCall(context, found.call))}`,
			]
		: [];
	return refused(
		context,
		"lab",
		[
			`${found.address}: an outside run's call, its request not in the stream`,
			`model: ${found.call.model ?? MISSING_IN_STATE}`,
			`answer: ${answer}`,
			...usage,
			`messages: ${MISSING_IN_STATE}`,
		].join("\n"),
		[gbenchLine("lab", "--new", name, "--from", found.address)],
	);
}

function fromVariant(
	context: LabContext,
	variant: string,
	name: string,
): VerbAnswer {
	const held = context.records.variants.get(variant);
	const lab = held ? context.records.labs.get(held.lab) : undefined;
	const written = lab ? readBody(lab.folder, variant) : undefined;
	if (!held || !lab || !written)
		return refused(context, "lab", `no variant v:${variant}`, [
			"gbench lab --help",
		]);
	return madeLab(
		context,
		name,
		{ from: "variant", variant },
		written,
		{ language: readIndex(lab.folder).language },
		`lab ${name}  from v:${variant}`,
	);
}

/** An empty system and user turn, the model and max_tokens given or missing (call-labs#D24). */
function newBody(model: unknown, maxTokens: unknown): WrittenBody {
	const head = `{"model":${JSON.stringify(model)},"max_tokens":${JSON.stringify(maxTokens)},"system":[{"type":"text","text":`;
	const middle = '}],"messages":[{"role":"user","content":';
	const empty = '""';
	const body = `${head}${empty}${middle}${empty}}]}`;
	const systemStart = Buffer.byteLength(head);
	const userStart = systemStart + 2 + Buffer.byteLength(middle);
	const spans: Span[] = [
		{
			address: "system[0]",
			role: "system",
			type: "text",
			start: systemStart,
			end: systemStart + 2,
			wasString: false,
		},
		{
			address: "messages[0].content[0]",
			role: "user",
			type: "text",
			start: userStart,
			end: userStart + 2,
			wasString: true,
		},
	];
	const spanned = { body: Buffer.from(body, "utf8"), spans };
	// V5-m7: no stream to miss parts from: what it has none of is written as optional
	return { ...spanned, files: filesOfBody(spanned, MISSING_IN_NEW_LAB) };
}

function created(
	context: LabContext,
	name: string,
	from: string | undefined,
): VerbAnswer {
	const address = from === undefined ? undefined : callAddressOf(from);
	const found = address ? foundCall(context, address) : undefined;
	if (from !== undefined && (!address || typeof found === "string"))
		return refused(
			context,
			"lab",
			typeof found === "string" ? found : `${from} is not a call`,
			[gbenchLine("lab", "--new", name)],
		);
	const call = typeof found === "object" ? found : undefined;
	const params = call ? paramsOf(call.call) : undefined;
	// D37, D38: what the call does not give is written as a default and said
	const model = params?.model || NEW_LAB_MODEL;
	const maxTokens = params?.maxTokens ?? NEW_LAB_MAX_TOKENS;
	const defaulted = [
		...(params?.model ? [] : [`model ${model}`]),
		...(params?.maxTokens == null ? [`max_tokens ${maxTokens}`] : []),
	];
	const written = newBody(model, maxTokens);
	return madeLab(
		context,
		name,
		{ from: "new" },
		written,
		// call-labs#D10: a lab with no call is sent as Python's
		{ language: call?.language ?? "python" },
		[
			call
				? `lab ${name}  new from ${call.address}'s model`
				: `lab ${name}  new`,
			...(defaulted.length ? [newLabDefaultsLine(defaulted)] : []),
		].join("\n"),
	);
}

/** `gbench lab <call|v:variant> --as <name>` and `gbench lab --new <name> [--from <call>]`. */
export function openedLab(
	context: LabContext,
	typed: string | undefined,
	flags: Record<string, string | boolean>,
	requestText?: string,
): VerbAnswer {
	const fromRequestPath = flags["from-request"];
	if (
		fromRequestPath !== undefined &&
		(typeof fromRequestPath !== "string" ||
			typed !== undefined ||
			flags.new !== undefined ||
			flags.from !== undefined)
	)
		return refused(
			context,
			"lab",
			"--from-request takes a file (or -) and no call address",
			["gbench lab --help"],
		);
	const name =
		typeof flags.new === "string"
			? flags.new
			: typeof flags.as === "string"
				? flags.as
				: undefined;
	if (!name)
		return refused(context, "lab", "a lab needs a name: --as <name>", [
			typed
				? gbenchLine("lab", typed, "--as", `${typed.replace(/\W+/g, "_")}_lab`)
				: "gbench lab --help",
		]);
	const file =
		fromRequestPath === "-" ? "stdin" : basename(String(fromRequestPath));
	const request =
		fromRequestPath === undefined
			? undefined
			: requestBodyOf(requestText, file);
	if (typeof request === "string")
		return refused(context, "lab", request, ["gbench lab --help"]);
	// lab-tags#1256: a request into a lab that exists is its next variant
	const existing = context.records.labs.get(name);
	if (request && existing)
		return reimported(
			context,
			existing,
			request.body,
			file,
			context.records.variants.takenNames(),
		);
	const refusal = nameRefusal(context, name);
	if (refusal) {
		const accepted = acceptedLabNameNear(
			name,
			graphIdsOf(context),
			context.records.variants.takenNames(),
		);
		return refused(context, "lab", refusal, [
			typeof flags.new === "string"
				? gbenchLine("lab", "--new", accepted)
				: gbenchLine("lab", ...(typed ? [typed] : []), "--as", accepted),
		]);
	}
	if (request)
		return fromRequest(context, request.body, request.object, file, name);
	if (typeof flags.new === "string")
		return created(
			context,
			name,
			typeof flags.from === "string" ? flags.from : undefined,
		);
	if (!typed)
		return refused(context, "lab", "lab needs a call or a variant", [
			"gbench lab --help",
		]);
	if (typed.startsWith("exp:")) return fromReplay(context, typed, name);
	const variant = labAddressOf(typed);
	if (variant?.kind === "variant")
		return fromVariant(context, variant.variant, name);
	return fromCall(context, typed, name);
}

/** A Messages body captured elsewhere, as a lab (from-request#1255): the file's text, its `stream` set by the bench. */
function fromRequest(
	context: LabContext,
	body: Buffer,
	object: Record<string, unknown>,
	file: string,
	name: string,
): VerbAnswer {
	return madeLab(
		context,
		name,
		{ from: "request", file },
		writtenOfRequest(body),
		// "python" selects the documented stable API version (2023-06-01): a version selector, not the source language
		{ language: "python", capture: "exact", exact: true },
		[
			`lab ${name}  from imported request ${file}  ${typeof object.model === "string" ? object.model : ""}`.trimEnd(),
			"the file's text is copied into the lab; stream set by the bench",
			"headers such as anthropic-beta are not carried; model and max_tokens are not checked, so a send may answer 400",
		].join("\n"),
	);
}

/** The call's first own label, kept on the lab's source (NEW-21). */
function labelOfCall(params: unknown): { label?: string } {
	const [label] = labelsOfCall(params);
	return label ? { label } : {};
}
