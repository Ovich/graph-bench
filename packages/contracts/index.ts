// The types the instance, the CLI and the page share (see-graph#D11, #D25): the control API and the read API.

// ---------- the control API (the CLI's, behind the instance's secret; see-graph#D11) ----------

/** The verbs that reach the instance; `doctor` and `--stop` stay in the CLI (see-graph#D11). */
export type VerbName = "brief" | "attach" | "run" | "wait" | "resume" | "show";

export const VERB_NAMES: readonly VerbName[] = [
	"brief",
	"attach",
	"run",
	"wait",
	"resume",
	"show",
];

export interface VerbRequest {
	verb: VerbName;
	/** The positionals after the verb. */
	args: string[];
	/** The flags as `lib/` parsed them, without their dashes. */
	flags: Record<string, string | boolean>;
	/** The caller's working folder. */
	folder: string;
	/** `--input-file`, `--input -`: read by the CLI, unparsed. */
	inputText?: string;
	/** `--value-file`, `--value -`: read by the CLI, unparsed. */
	valueText?: string;
}

/** PD33's exit codes, one table for the CLI and every verb's handler (see-graph §9, c1-F10). */
export const EXIT = {
	done: 0,
	failed: 1,
	refused: 2,
	stillRunning: 3,
	noProgress: 4,
	serverUnreachable: 5,
	interrupted: 6,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** PD42's envelope, plus the text the CLI prints and its exit code. */
export interface VerbAnswer {
	kind: string;
	address: string;
	data: unknown;
	truncated: boolean;
	next: string[];
	/** The output lines, rendered by the instance; Activity stores the first. */
	text: string;
	exit: ExitCode;
}

/** `GET /_instance/ping`. */
export interface InstancePing {
	folder: string;
	pid: number;
	/** Whether the instance was started with `GBENCH_ATTACH_AUTHORIZATION` (see-graph#D13, #D24); never its value. */
	authHeader: boolean;
}

// ---------- the read API (the page's, behind the page session; see-graph#D25) ----------

/** What the instance serves at `GET /api/state` and the page's frame reads (grounding#D30, #D20). */
export interface InstanceState {
	/** The project folder the instance was started in. */
	project: { folder: string; name: string };
	/** The Agent Servers attached, each with its graphs. */
	servers: AgentServerState[];
	instance: { port: number; startedAt: string; version: string };
	/** The newest runs, newest first. */
	runs: RunSummary[];
	/** The newest Activity rows, oldest first. */
	activity: ActivityRow[];
}

export type ReachabilityState =
	| "up"
	| "reloading"
	| "cant-reach"
	| "unhealthy"
	| "needs-credentials";

/** A graph's state: its server's reachability, or `gone` when its server no longer serves it, kept with its history (see-graph#D12). */
export type GraphServingState = ReachabilityState | "gone";

export interface AgentServerState {
	url: string;
	language: "js" | "python";
	up: boolean;
	state?: ReachabilityState;
	graphs: GraphState[];
}

/** A graph as the Agent Server names it, with the bench's state of it. */
export interface GraphState {
	graph_id: string;
	assistant_id: string;
	name: string;
	state?: GraphServingState;
	/** When `state` last changed (ISO). */
	since?: string;
	/** The Activity seqs that mark this graph (see-graph#D28): the page decides the mark. */
	markSources?: number[];
	/** How many runs the records hold for it, the sidebar's `3r` (calls#D22). */
	runCount?: number;
}

/** `GET /api/graphs/:graphId/structure`: `/assistants/{id}/graph?xray=1` as the server sends it, never stored (see-graph#D6). */
export type GraphStructure = unknown;

export type RunStatus =
	| "pending"
	| "running"
	| "success"
	| "error"
	| "interrupted"
	| "timeout";

export interface RunSummary {
	graphId: string;
	/** `r<n>` or its label (see-graph#D14). */
	name: string;
	address: string;
	threadId: string;
	runId: string;
	status: RunStatus;
	threadStatus?: string;
	startedBy: string;
	byBench: boolean;
	startedAt: string;
	endedAt?: string;
	/** The run's model calls (calls#D23). */
	calls: number;
	/** The run's tool calls (calls#D23). */
	tools: number;
	/** Where its calls come from (calls#D18, T14): the bench's stream, the thread's state, or no state kept by the server. */
	callsFrom: CallsFrom;
	/**
	 * D35: a bench run whose calls were (partly) read from its thread's state because the bench was down while it ran;
	 * `after` the last call read from its stream (`"0001"`), null when the first call was already read from state.
	 * Null when none was. The CLI's line: "calls after <after> read from its state: the bench was down while it ran".
	 */
	readFromState: { after: string | null } | null;
}

export interface RunTask {
	namespace: string;
	node: string;
	taskId: string;
	step: number;
	startedAt: string;
	endedAt?: string;
	error?: string;
}

export interface RunCheckpoint {
	namespace: string;
	checkpointId: string;
	parentId?: string;
	step: number;
	createdAt: string;
}

export interface RunInterrupt {
	kind: "static" | "dynamic";
	node: string;
	payload?: unknown;
}

/**
 * How a waiting thread is resumed (see-graph#D15, #D21): a dynamic interrupt's answer is the agent's to choose, so
 * its line is a hint; a static one resumes as printed. `threadRef` is `<graph_id>/thread:<id>`.
 */
export function resumeLineOf(
	threadRef: string,
	interrupt: Pick<RunInterrupt, "kind">,
): string {
	switch (interrupt.kind) {
		case "dynamic":
			return `answer it: gbench resume ${threadRef} --value <your answer>`;
		case "static":
			return `gbench resume ${threadRef}`;
		default: {
			const unknownKind: never = interrupt.kind;
			throw new Error(
				`an interrupt of an unknown kind: ${String(unknownKind)}`,
			);
		}
	}
}

/** `GET /api/runs/:graphId/:run`. */
export interface RunDetail extends RunSummary {
	tasks: RunTask[];
	checkpoints: RunCheckpoint[];
	interrupt?: RunInterrupt;
	error?: string;
	values?: unknown;
	worktree: string;
	commit: string;
}

export interface ActivityRow {
	seq: number;
	at: string;
	kind: "verb" | "event";
	/** Whether the row is an act the page follows (see-graph#D28). */
	act: boolean;
	graphId?: string;
	run?: string;
	/** The mark the row sets on its graph (see-graph#D28); null clears it; absent leaves it. */
	mark?: GraphMark | null;
	/** A verb row's command as the agent ran it (`gbench run review_js --input '@example'`); `text` is then its result (v4-F16). */
	command?: string;
	text: string;
}

/** A graph's mark in the sidebar, the strongest first (see-graph#D4). */
export type GraphMark = "down" | "interrupted" | "running" | "new";

/** One message of `GET /api/live` (SSE): the records' newest seq. */
export interface LiveMessage {
	seq: number;
}

// ---------- the run's calls (calls#D10, #D13, #D14, #D16, #D17, #D21, #D23) ----------

/** A model call, a tool, or a custom event of the run's `custom` stream (calls#D25). */
export type CallKind = "model" | "tool" | "custom";

/** A model call answers, a tool runs; both end or fail (calls#D17). */
export type CallState = "answering" | "running" | "ended" | "failed";

/** Where a row came from: the bench's own stream, or an outside run's thread state (calls#D18). */
export type CallSource = "live" | "state";

/** One row of `GET /api/runs/:graphId/:run/calls`, in run order. */
export interface CallRow {
	/** The row's place in the run, 1-based, every kind counted. */
	seq: number;
	kind: CallKind;
	/** A model call's number, `1` for `0001` (calls#D11); tools and custom rows have none. */
	n?: number;
	/** A model call's number as shown, `"0001"`; null for a tool or a custom row (calls#D11). */
	number: string | null;
	/** `<graph>/<run>/<0001>` for a model call, its address in `show` and the page. */
	address?: string;
	node: string;
	/** The node path from the root, `["research", "think"]`. */
	path: string[];
	step: number;
	/** A model call's model; a tool's name. */
	model?: string;
	/** A tool's or a custom event's name. */
	name?: string;
	state: CallState;
	/** When it was sent (ISO), absent for a state call. */
	sentAt?: string;
	/** Ended − sent (calls#D16). */
	tookMs?: number;
	/** First content − sent; absent when no chunk came. */
	firstTokenMs?: number;
	/** `usage_metadata.input_tokens` (calls#D15). */
	inputTokens?: number;
	/** `usage_metadata.output_tokens`. */
	outputTokens?: number;
	/** The row's tags: `tool_use <name>` for each tool it asked for. */
	tags: string[];
	error?: string;
	/** A tool's output or a custom event's data, cut, for the row. */
	preview?: string;
	source: CallSource;
}

/** One block of a call's context or response, addressed as PD90 (calls#D13). */
export interface Block {
	/** `system[0]`, `messages[2].content[0]`, `response.content[1]`. */
	address: string;
	role: "system" | "user" | "assistant";
	type: "text" | "thinking" | "tool_use" | "tool_result" | "json";
	chars: number;
	/** Whether the part carries a `cache_control`. */
	cacheControl: boolean;
	text: string;
}

/** The parameters the stream carries, and what it does not (calls#D14). */
export interface CallParameters {
	model?: string;
	provider?: string;
	maxTokens?: number;
	/** Absent when not set: the page reads `—`. */
	temperature?: number;
	/** `tools`, `tool_choice`, `thinking or effort`. */
	notInStream: string[];
}

/** The timing stored whole, ms from the run's start (calls#D16). */
export interface CallTiming {
	sentMs?: number;
	firstContentMs?: number;
	firstThinkingMs?: number;
	firstTextMs?: number;
	lastChunkMs?: number;
	endedMs?: number;
}

/** `GET /api/runs/:graphId/:run/calls/:call`: a model call whole. */
export interface CallDetail {
	row: CallRow;
	parameters: CallParameters;
	/** The request's blocks in the cache prefix's order; empty for a state call. */
	context: Block[];
	response: Block[];
	timing: CallTiming;
	stopReason?: string;
	/** `usage_metadata` and `response_metadata.usage`, as stored. */
	usage?: unknown;
	responseUsage?: unknown;
}

// The calls' rules, decided once (calls plan §9): every reader of a row asks these, never its kind or state strings.

/** A model call, numbered and addressable (calls#D11); a tool or a custom row is not. */
export function isModelCall(row: { kind: CallKind }): boolean {
	return row.kind === "model";
}

/** A model call that failed (calls#D17): the one a failed run names. */
export function isFailedModelCall(row: {
	kind: CallKind;
	state: CallState;
}): boolean {
	return isModelCall(row) && row.state === "failed";
}

/** A row still live: a model call answering or a tool running (calls#D17). */
export function isLiveRow(row: { state: CallState }): boolean {
	return row.state === "answering" || row.state === "running";
}

/** A model call's number as shown, `0001` (calls#D11). */
export function callNumberOf(n: number): string {
	return String(n).padStart(4, "0");
}

/**
 * Where a run's calls come from (calls#D18): `stream` a run the bench started, followed live; `state` another
 * client's run, read from its thread's state; `no-state` another client's stateless run, which the server keeps no
 * state for, so it has no calls to read; `pending` another client's run still running, its calls read when it ends.
 */
export type CallsFrom = "stream" | "state" | "no-state" | "pending";
