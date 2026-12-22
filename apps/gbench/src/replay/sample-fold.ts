// A replayed run's stream folded into its sample (node-replay §3 replay, #D7): each model call with its usage, cost and
// cache, each node's output; the sample's own, never the project's runs or calls.
import {
	ChatEvents,
	ChatUsage,
	type StreamPart,
	type Usage,
} from "@graph-bench/langgraph";
import type { SampleCallRecord, SampleRecord } from "../records";
import type { RunError } from "./failure-cause";

/** Characters a token holds, leaning high on what is paid. */
const CHARACTERS_A_TOKEN = 4;

/** What a call answered without counts was likely billed: its request and its answer, a token each four characters. */
function estimatedUsageOf(request: unknown, answer: unknown): Usage {
	const tokens = (what: unknown) =>
		Math.ceil((JSON.stringify(what ?? "")?.length ?? 0) / CHARACTERS_A_TOKEN);
	const input = tokens(request);
	return {
		input,
		plain: input,
		read: 0,
		written: 0,
		output: tokens(answer),
		split: "not reported",
		inferenceGeo: null,
		reported: "whole",
		outputFrom: "usage",
	};
}

/** A model call's dollars, null when its model has no price. */
export type PriceOfCall = (model: string | null, usage: Usage) => number | null;

/** What the fold gives; the sample's id, case, version and timing are the caller's. */
export type FoldedSample = Pick<
	SampleRecord,
	"nodes" | "calls" | "cost" | "cache"
>;

export class SampleFold {
	private readonly callByLcRun = new Map<string, SampleCallRecord>();
	private readonly calls: SampleCallRecord[] = [];
	private readonly nodes: {
		node: string;
		namespace: string[];
		output: unknown;
		at: number;
		ms: number;
	}[] = [];
	/** When the fold began, on `now`'s clock: each node's offset counts from it. */
	private readonly startedMs: number;
	/** When the last node ended: the next one ran from there. */
	private lastEndMs: number;
	/** The run's error, when its stream said one. */
	error: RunError | undefined;
	/** The Agent Server's run id, from the stream's metadata: the capture hook tags the run's calls with it. */
	runId: string | undefined;

	constructor(
		private readonly priceOf: PriceOfCall,
		private readonly now: () => number = () => performance.now(),
	) {
		this.startedMs = now();
		this.lastEndMs = this.startedMs;
	}

	part(part: StreamPart): void {
		if (part.event === "error") {
			this.error = errorOf(part.data);
			return;
		}
		if (part.event === "metadata") {
			const runId = (part.data as { run_id?: unknown } | null)?.run_id;
			if (typeof runId === "string") this.runId ??= runId;
			return;
		}
		if (part.event === "updates") {
			this.updates(part.data, part.namespace);
			return;
		}
		const event = ChatEvents.of(part);
		if (event?.kind === "chat-model-start") {
			const call: SampleCallRecord = {
				node: event.at.node,
				step: stepOf(event.at.checkpointNs) || event.at.node,
				...(event.labels[0] ? { label: event.labels[0] } : {}),
				...(event.model ? { model: event.model } : {}),
				usage: null,
				cost: null,
				cache: { read: 0, write: 0 },
				request: event.messages,
			};
			this.callByLcRun.set(event.lcRunId, call);
			this.calls.push(call);
			return;
		}
		if (event?.kind === "chat-model-end") {
			const call = this.callByLcRun.get(event.lcRunId);
			if (!call) return;
			const reported = ChatUsage.of(event.usage, event.responseUsage);
			// answered without its counts (T48): priced from an estimate of them, and marked so
			const usage =
				reported.reported === "none"
					? estimatedUsageOf(call.request, event.output)
					: reported;
			call.usage =
				reported.reported === "none" ? { ...usage, estimated: true } : usage;
			call.cost = this.priceOf(call.model ?? null, usage);
			call.cache = { read: usage.read, write: usage.written };
			call.response = event.output;
		}
	}

	/** `kept`: which nodes' outputs the sample keeps (a nested case: its own node only); every call is kept. */
	sample(
		kept: (node: string, namespace: string[]) => boolean = () => true,
	): FoldedSample {
		return {
			nodes: this.nodes
				.filter((each) => kept(each.node, each.namespace))
				.map(({ node, output, at, ms }) => ({ node, output, at, ms })),
			calls: this.calls,
			cost: this.calls.reduce((sum, call) => sum + (call.cost ?? 0), 0),
			cache: {
				read: this.calls.reduce((sum, call) => sum + call.cache.read, 0),
				write: this.calls.reduce((sum, call) => sum + call.cache.write, 0),
			},
		};
	}

	/**
	 * `{node: output}`; LangGraph's own keys (`__interrupt__`) are no node's. A node's update comes as it ends: it ran from
	 * the end of the one before (node-replay T11, the run screen's timeline).
	 */
	private updates(data: unknown, namespace: string[]): void {
		if (typeof data !== "object" || data === null) return;
		const endMs = this.now();
		const at = Math.round(this.lastEndMs - this.startedMs);
		const ms = Math.round(endMs - this.lastEndMs);
		let ended = false;
		for (const [node, output] of Object.entries(data))
			if (!node.startsWith("__")) {
				this.nodes.push({ node, namespace, output, at, ms });
				ended = true;
			}
		if (ended) this.lastEndMs = endMs;
	}
}

/** `write:<task>|draft:<task>` → `write`: the graph's own step a checkpoint's namespace stands under. */
const stepOf = (checkpointNs: string): string =>
	checkpointNs.split("|")[0]?.split(":")[0] ?? "";

function errorOf(data: unknown): RunError {
	const { error, message } = (data ?? {}) as {
		error?: unknown;
		message?: unknown;
	};
	return {
		...(typeof error === "string" ? { name: error } : {}),
		text: typeof message === "string" ? message : JSON.stringify(data),
	};
}
