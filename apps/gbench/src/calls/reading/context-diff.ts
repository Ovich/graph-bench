// `show <call> --context-diff` (graph-bench-state#D8, #D23): a call's messages against an earlier call's, aligned by
// message id when both carry one, else by position; a message is changed when its content blocks differ.
import {
	type ContextDiffItem,
	callNumberOf,
	EXIT,
	isModelCall,
	type StateAnswer,
	type VerbAnswer,
} from "@graph-bench/contracts";
import type { Message } from "@graph-bench/langgraph";
import { gbenchLine } from "../../lib/command-lines";
import { aboutAddress, answerOf, refused } from "../../lib/verb-answers";
import type { CallRecord, RunRow } from "../../records/reader";
import { partText } from "./call-views";
import { RUNS_ON_THREAD_MAX } from "./consts";
import type { CallsOf } from "./read-calls";

/** What the call is diffed against: the previous call of its node (the default), or of its run. */
export type ContextDiffAgainst = "node" | "run";

/** One message of a call's context, its id read from the start's raw input when the server sent one. */
interface ContextMessage {
	role: string;
	id: string | null;
	blocks: { type: string; text: string }[];
}

type BlockChange = ContextDiffItem["blocks"][number];

const DIFF_TEXT_CHARS = 160;

const oneLine = (text: string): string => {
	const flat = text.replace(/\s+/g, " ");
	return flat.length > DIFF_TEXT_CHARS
		? `${flat.slice(0, DIFF_TEXT_CHARS - 1)}…`
		: flat;
};

/** The ids of the raw input's messages (LangChain's serialized form or plain dicts), by position. */
function rawIdsOf(rawInput: unknown): (string | null)[] {
	const list = Array.isArray(rawInput)
		? Array.isArray(rawInput[0])
			? rawInput[0]
			: rawInput
		: [];
	return list.map((message: unknown) => {
		const fields = (message ?? {}) as {
			id?: unknown;
			kwargs?: { id?: unknown };
		};
		const id = fields.kwargs?.id ?? fields.id;
		return typeof id === "string" ? id : null;
	});
}

function contextMessagesOf(call: CallRecord): ContextMessage[] {
	const messages = Array.isArray(call.context)
		? (call.context as Message[])
		: [];
	const ids = rawIdsOf(call.rawInput);
	const idsAlign = ids.length === messages.length;
	return messages.map((message, i) => ({
		role: message.role,
		id: idsAlign ? (ids[i] ?? null) : null,
		blocks: message.parts.map((part) => ({
			type: part.type,
			text: partText(part),
		})),
	}));
}

function blockChangesOf(
	before: ContextMessage,
	after: ContextMessage,
): BlockChange[] {
	const changes: BlockChange[] = [];
	const most = Math.max(before.blocks.length, after.blocks.length);
	for (let j = 0; j < most; j++) {
		const was = before.blocks[j];
		const is = after.blocks[j];
		if (!was && is) changes.push({ change: "added", ...is });
		else if (was && !is) changes.push({ change: "removed", ...was });
		else if (was && is && (was.type !== is.type || was.text !== is.text))
			changes.push({ change: "changed", ...is });
	}
	return changes;
}

/** D23: each message of `after` paired with one of `before`, by id when both have one, else by position. */
export function contextDiffOf(
	before: ContextMessage[],
	after: ContextMessage[],
	addressOf: (index: number) => string,
): ContextDiffItem[] {
	const paired = new Set<number>();
	const items: ContextDiffItem[] = [];
	after.forEach((message, index) => {
		const byId =
			message.id === null
				? -1
				: before.findIndex((each) => each.id === message.id);
		const byPosition =
			before[index] && before[index].id === null && !paired.has(index)
				? index
				: -1;
		const match = byId >= 0 ? byId : message.id === null ? byPosition : -1;
		const item = {
			address: addressOf(index),
			index,
			role: message.role,
			messageId: message.id,
		};
		const was = match >= 0 ? before[match] : undefined;
		if (!was) {
			items.push({
				...item,
				change: "added",
				blocks: message.blocks.map((block) => ({ change: "added", ...block })),
			});
			return;
		}
		paired.add(match);
		const blocks = blockChangesOf(was, message);
		items.push({ ...item, change: blocks.length ? "changed" : "same", blocks });
	});
	before.forEach((message, index) => {
		if (paired.has(index)) return;
		items.push({
			address: `${addressOf(index)} (before)`,
			change: "removed",
			index,
			role: message.role,
			messageId: message.id,
			blocks: message.blocks.map((block) => ({ change: "removed", ...block })),
		});
	});
	return items;
}

/** The earlier call: in the run, else (a later turn's first call) in the thread's run before it, of the node unless `run`. */
function earlierCallOf(
	context: CallsOf,
	run: RunRow,
	call: CallRecord,
	against: ContextDiffAgainst,
): { run: RunRow; call: CallRecord } | undefined {
	const fits = (each: CallRecord) =>
		isModelCall(each) && (against === "run" || each.node === call.node);
	const inRun = context.records.calls
		.of(run)
		.filter((each) => fits(each) && (each.n ?? 0) < (call.n ?? 0))
		.at(-1);
	if (inRun) return { run, call: inRun };
	const thread = context.records.runs
		.list({ graphId: run.graphId, limit: RUNS_ON_THREAD_MAX })
		.filter((each) => each.threadId === run.threadId);
	const before = thread.slice(
		thread.findIndex((each) => each.name === run.name) + 1,
	);
	for (const earlier of before) {
		const last = context.records.calls.of(earlier).filter(fits).at(-1);
		if (last) return { run: earlier, call: last };
	}
	return undefined;
}

function itemLines(item: ContextDiffItem): string[] {
	const head = `${item.address}  ${item.change}  ${item.role}${item.messageId ? ` id ${item.messageId}` : ""}`;
	return [
		head,
		...item.blocks.map(
			(block) => `    ${block.change} ${block.type}: ${oneLine(block.text)}`,
		),
	];
}

/** `show <graph>/<run>/<call> --context-diff [--against run]`, the call resolved by the caller. */
export function contextDiffAnswer(
	context: CallsOf,
	run: RunRow,
	call: CallRecord,
	address: string,
	against: ContextDiffAgainst,
): VerbAnswer {
	const earlier = earlierCallOf(context, run, call, against);
	if (!earlier)
		return refused(
			context,
			"show",
			`${address} has no earlier call ${against === "node" ? `of step ${call.node} ` : ""}on its run or thread to diff against`,
			against === "node"
				? [gbenchLine("show", address, "--context-diff", "--against", "run")]
				: [gbenchLine("show", address)],
		);
	const earlierAddress = `${earlier.run.graphId}/${earlier.run.name}/${callNumberOf(earlier.call.n ?? 0)}`;
	const all = contextDiffOf(
		contextMessagesOf(earlier.call),
		contextMessagesOf(call),
		(index) => `${address}:messages[${index}]`,
	);
	const items = all.filter((item) => item.change !== "same");
	const count = (change: ContextDiffItem["change"]) =>
		all.filter((item) => item.change === change).length;
	const summary = `${address} against ${earlierAddress}: ${count("added")} added, ${count("removed")} removed, ${count("changed")} changed, ${count("same")} same`;
	const answer: StateAnswer<"context-diff"> = {
		address,
		kind: "context-diff",
		summary,
		items,
		truncated: null,
		next: [gbenchLine("show", address), gbenchLine("show", earlierAddress)],
	};
	const text = [summary, ...items.flatMap(itemLines)].join("\n");
	return aboutAddress(
		context,
		answerOf(context, "context-diff", text, answer.next, EXIT.done, answer),
		address,
	);
}
