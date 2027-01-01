// What the page draws of the labs (call-lab#D3, #D4): the list's rows, one lab's one or two columns, a column's copy.
import {
	type ContextCopy,
	callNumberOf,
	type LabAnswer,
	type LabAnswerPart,
	type LabColumn,
	type LabList,
	type LabPage,
	replayNameOf,
} from "@graph-bench/contracts";
import { ChatReplies, ChatUsage } from "@graph-bench/langgraph";
import { CallReading } from "../../calls/reading";
import { CostReading, refusedByCap, usageOfCall } from "../../cost/reading";
import type { LabRecord, RecordsReader, RunRow } from "../../records/reader";
import { labCopyOf } from "./context-copy";
import { foundCall } from "./found-call";
import type { SendsUnderWay } from "./free-sends";
import { callAddressOf } from "./lab-addresses";
import { type Column, columnOf, isEditedLab } from "./lab-columns";
import type { LabReadContext } from "./lab-context";
import { readIndex } from "./lab-folder";
import { noteOf } from "./lab-reads";
import { replayCallOf } from "./replay-call";
import { topLevelValues } from "./request-body";
import { runKeyAt } from "./run-key";
import { stopOf } from "./run-stop";

/** The samples Run is judged for before the person says how many. */
const RUNS_JUDGED = 3;

/** A replay read as a run (`RunReading.withReplay`), given by the instance: lab/ imports nothing of runs/. */
export type ReplayAsRun = (
	records: RecordsReader,
	id: string,
	name: string,
) => { records: RecordsReader; run: RunRow } | undefined;

/** What is under way, as the bench keeps it in the records (`now`). */
const underWayAsKept = (
	records: RecordsReader,
	lab: string,
): SendsUnderWay => ({
	inFlight: (variant) => records.now.lab(lab)?.inFlight[variant] ?? 0,
	refusedByCap: (...asked) =>
		refusedByCap(records, records.now.held()?.dollars ?? 0, ...asked),
});

interface Origin {
	node: string;
	address: string;
	href?: string;
}

/** Where Runs shows that call of a run, as the page's address writes it. */
const callHrefOf = (graphId: string, run: string, n: number) =>
	`#${[graphId, run, callNumberOf(n)]
		.map((part) => encodeURIComponent(part).replaceAll("%3A", ":"))
		.join("/")}?tool=calls`;

/** The replay's call, where the replay read as a run holds it; else the replay. */
function replayHrefOf(
	context: LabReadContext,
	address: string,
	asRun: ReplayAsRun | undefined,
): string | undefined {
	const found = replayCallOf(context, address);
	if (typeof found !== "object") return undefined;
	const its = asRun?.(found.records, found.id, replayNameOf(found.sample));
	const call =
		its &&
		foundCall(
			{ ...context, records: its.records },
			{ graphId: its.run.graphId, run: its.run.name, n: found.place },
		);
	return its && typeof call === "object"
		? callHrefOf(its.run.graphId, its.run.name, found.place)
		: `#${found.sample}`;
}

/** The call a lab comes from, through the variants it was opened from; else the lab itself. */
function originOf(
	context: LabReadContext,
	lab: LabRecord,
	asRun?: ReplayAsRun,
	depth = 0,
): Origin {
	const { source } = lab;
	const own = { node: lab.name, address: `lab:${lab.name}` };
	if (source.from === "call") {
		const typed = callAddressOf(source.address);
		const found = typed ? foundCall(context, typed) : undefined;
		return {
			node: source.node,
			address: source.address,
			...(typeof found === "object"
				? { href: callHrefOf(source.graphId, found.run.name, source.n) }
				: {}),
		};
	}
	if (source.from === "replay") {
		const href = replayHrefOf(context, source.address, asRun);
		return {
			node: source.node,
			address: source.address,
			...(href ? { href } : {}),
		};
	}
	if (source.from !== "variant" || depth > 20) return own;
	const parent = context.records.variants.get(source.variant);
	const from = parent ? context.records.labs.get(parent.lab) : undefined;
	return from ? originOf(context, from, asRun, depth + 1) : own;
}

/** The words of an answer, from a stream's message (`parts`) or the API's (`content`). */
function partsOf(response: unknown): LabAnswerPart[] {
	const { parts, content } = (response ?? {}) as {
		parts?: unknown;
		content?: unknown;
	};
	const held = Array.isArray(parts)
		? ChatReplies.reassembled(parts as never)
		: (parts ?? content);
	if (typeof held === "string") return [{ type: "text", text: held }];
	if (!Array.isArray(held)) return [];
	return (held as Record<string, unknown>[]).flatMap(
		(part): LabAnswerPart[] => {
			switch (part.type) {
				case "text":
				case "thinking":
					return [
						{ type: part.type, text: String(part.text ?? part.thinking ?? "") },
					];
				case "tool_use":
					return [
						{ type: "tool_use", name: String(part.name), input: part.input },
					];
				default:
					return [];
			}
		},
	);
}

const numbered = (cost: number | null | undefined, out?: number | null) => ({
	...(cost === null || cost === undefined ? {} : { cost }),
	...(out ? { tokensOut: out } : {}),
});

/** The answer the call was recorded with, when it still is on record. */
function recordedAnswer(
	context: LabReadContext,
	lab: LabRecord,
): LabAnswer | undefined {
	const { source } = lab;
	if (source.from === "replay") {
		const found = replayCallOf(context, source.address);
		if (typeof found !== "object" || !found.call.response) return undefined;
		const usage = found.call.usage as { output?: number } | null;
		return {
			name: "recorded in the replay",
			status: "answered",
			parts: partsOf(found.call.response),
			...numbered(found.call.cost, usage?.output),
		};
	}
	if (source.from !== "call") return undefined;
	const typed = callAddressOf(source.address);
	const found = typed ? foundCall(context, typed) : undefined;
	if (typeof found !== "object") return undefined;
	const { call } = found;
	const isFailed = call.state === "failed";
	if (!isFailed && !call.response) return undefined;
	return {
		name: "recorded in the run",
		status: isFailed ? "failed" : "answered",
		parts: partsOf(call.response),
		...(call.sentMs !== undefined && call.endedMs !== undefined
			? { tookMs: call.endedMs - call.sentMs }
			: {}),
		...numbered(
			CostReading.ofCall(context, call).cost,
			usageOfCall(call).output,
		),
		...(isFailed ? { error: call.error ?? "the call failed" } : {}),
	};
}

/** The variant's samples, oldest first, `run 1`, `run 2`…; asks are not on the page. */
function sampleAnswers(context: LabReadContext, variant: string): LabAnswer[] {
	return context.records.tries
		.ofVariant(variant)
		.filter((each) => each.kind === "try")
		.map((each, at) => ({
			name: `run ${at + 1}`,
			status: each.status,
			parts: partsOf(each.response),
			...(each.endedMs && each.sentMs
				? { tookMs: each.endedMs - each.sentMs }
				: {}),
			...numbered(
				each.cost,
				each.usage ? ChatUsage.ofProvider(each.usage).output : undefined,
			),
			...(each.error ? { error: each.error } : {}),
			...(each.notSent ? { notSent: each.notSent } : {}),
		}));
}

/** The lab's note in the page's words: no command is printed on the page. */
const pageNoteOf = (note: string) =>
	note.replace(
		/\S+ capture on and run again for an exact lab/g,
		"capture was off: the exact request was not recorded",
	);

/** The body as a send has it: `stream` first (call-labs#D10). */
function asSent({ written }: Column): Record<string, unknown> {
	const body = written.body.toString("utf8");
	return JSON.parse(
		body.startsWith("{") ? `{"stream":true,${body.slice(1)}` : body,
	);
}

/** What the model does not read: every other key, and `output_config`'s beside its format. */
function parametersOf(body: Buffer): Record<string, unknown> {
	const {
		system: _system,
		messages: _messages,
		tools: _tools,
		output_config,
		...rest
	} = topLevelValues(body);
	const { format: _format, ...output } = (output_config ?? {}) as Record<
		string,
		unknown
	>;
	return { stream: true, ...rest, ...output };
}

function drawnColumn(
	context: LabReadContext,
	column: Column,
	hasKey: boolean,
	asRun: ReplayAsRun,
): LabColumn {
	const { lab, of, isEdited } = column;
	const origin = originOf(context, lab, asRun);
	const note = noteOf(context, lab);
	const recorded = isEdited ? undefined : recordedAnswer(context, lab);
	const variant = column.variant;
	const answers = [
		...(recorded ? [recorded] : []),
		...(variant ? sampleAnswers(context, variant) : []),
	];
	const costs = answers.flatMap((each) =>
		each.status === "answered" && each.cost !== undefined ? [each.cost] : [],
	);
	const stop = stopOf(
		{ ...context, underWay: underWayAsKept(context.records, lab.name) },
		column,
		RUNS_JUDGED,
		hasKey,
	);
	const request = asSent(column);
	return {
		lab: lab.name,
		of,
		node: origin.node,
		address: isEdited ? `v:${column.name}` : origin.address,
		isEdited,
		...(!isEdited && origin.href ? { href: origin.href } : {}),
		...(note ? { note: pageNoteOf(note) } : {}),
		request,
		parameters: parametersOf(column.written.body),
		blocks: CallReading.blocksOfBody(request),
		answers,
		...(costs.length
			? { costEach: costs.reduce((sum, each) => sum + each, 0) / costs.length }
			: {}),
		...(stop === undefined ? {} : { stop }),
	};
}

/** `GET /api/labs/:name`: the lab's pair, the same from either of the two; alone, the call and its edit once its files changed. */
export function labPage(
	context: LabReadContext,
	name: string,
	asRun: ReplayAsRun,
): LabPage | null {
	const own = context.records.labs.get(name);
	if (!own) return null;
	const lab =
		context.records.labs.list().find((each) => each.beside === name) ?? own;
	const beside = lab.beside ? context.records.labs.get(lab.beside) : undefined;
	const asked: [LabRecord, "recorded" | "files"][] = beside
		? [
				[lab, "files"],
				[beside, "files"],
			]
		: isEditedLab(context, lab)
			? [
					[lab, "recorded"],
					[lab, "files"],
				]
			: [[lab, "recorded"]];
	const hasKey = runKeyAt(context.records.project.folder) !== undefined;
	return {
		name,
		columns: asked.flatMap(([each, of]) => {
			const column = columnOf(context, each, of);
			return column ? [drawnColumn(context, column, hasKey, asRun)] : [];
		}),
	};
}

/** `GET /api/labs/:name/copy`: the column's request up to and with a block. */
export function columnCopy(
	context: LabReadContext,
	name: string,
	of: "recorded" | "files",
	block: string,
): ContextCopy | string {
	const lab = context.records.labs.get(name);
	const column = lab ? columnOf(context, lab, of) : undefined;
	if (!lab || !column) return `no lab ${name}`;
	return labCopyOf(
		JSON.parse(column.written.body.toString("utf8")),
		readIndex(lab.folder).language,
		block,
	);
}

/** `GET /api/labs`, the last used first; a lab beside another is not a row of its own. */
export function labList(context: LabReadContext): LabList {
	const labs = context.records.labs.list();
	const hidden = new Set(labs.map((lab) => lab.beside));
	const rows = labs
		.filter((lab) => !hidden.has(lab.name))
		.map((lab) => {
			const pair = [lab, ...labs.filter((other) => other.name === lab.beside)];
			const sent = pair.flatMap((each) =>
				context.records.variants
					.ofLab(each.name)
					.flatMap((variant) => context.records.tries.ofVariant(variant.name))
					.filter((one) => one.kind === "try"),
			);
			const last = Math.max(0, ...sent.map((each) => each.sentMs ?? 0));
			const origins = pair.map((each) => originOf(context, each));
			return {
				name: lab.name,
				calls: [...new Set(origins.map((each) => each.node))],
				from: origins[0]?.address ?? "",
				runs: sent.length,
				spent: pair.reduce((sum, each) => sum + each.spent, 0),
				lastUsed: last ? new Date(last).toISOString() : lab.created,
			};
		});
	return {
		labs: rows.sort((left, right) =>
			right.lastUsed.localeCompare(left.lastUsed),
		),
	};
}
