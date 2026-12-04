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
