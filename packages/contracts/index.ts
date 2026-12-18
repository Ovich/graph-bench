// The types the instance, the CLI and the page share (see-graph#D11, #D25): the control API and the read API.

// ---------- the control API (the CLI's, behind the instance's secret; see-graph#D11) ----------

/** The verbs that reach the instance; `doctor` and `--stop` stay in the CLI (see-graph#D11). */
export type VerbName =
	| "brief"
	| "attach"
	| "detach"
	| "run"
	| "wait"
	| "resume"
	| "show"
	| "lab"
	| "resend"
	| "experiment"
	| "compare"
	| "confirm"
	| "calibrate"
	| "golden"
	| "decide"
	| "human"
	| "verdict"
	| "purge"
	| "record"
	| "grade"
	| "rates"
	| "find"
	| "version"
	| "replay";

export const VERB_NAMES: readonly VerbName[] = [
	"brief",
	"attach",
	"detach",
	"run",
	"wait",
	"resume",
	"show",
	"lab",
	"resend",
	"experiment",
	"compare",
	"confirm",
	"calibrate",
	"golden",
	"decide",
	"human",
	"verdict",
	"purge",
	"record",
	"grade",
	"rates",
	"find",
	"version",
	"replay",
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
	/** run-node#1247: `--state-file`, read by the CLI, unparsed. */
	stateText?: string;
	/** run-config#1254: `--config-file`, read by the CLI, unparsed: the run's `configurable`. */
	configText?: string;
	/** grades#1252: the `--input-file` path as typed, for a run's default case. */
	inputFile?: string;
	/** `lab --from-request` of several files or a folder, read by the CLI. */
	files?: { path: string; text: string }[];
	/** key-per-send#1251: `resend`'s key and base URL from the calling shell, used for that act only. */
	send?: SendKey;
	/** The command as the agent typed it, quoted to re-run, a file it named by its absolute path (fixes#D16); absent when it cannot run as printed. */
	command?: string;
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
	/** Waiting on the human: the mandate not agreed, a stop due, a keep waiting for the yes, paused (experiments#D19). */
	waitingOnHuman: 7,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** PD42's envelope, plus the text the CLI prints and its exit code. */
/** `gbench purge --older-than <dur>`'s data (index slice #1242 §5): what went, the home's size before and after, and the files left, with why. */
export interface PurgeOlderData {
	olderThan: string;
	recordings: number;
	runs: number;
	labs: number;
	experiments: number;
	bytesBefore: number;
	bytesAfter: number;
	notRemoved: { name: string; why: string }[];
}

/** One project home on this machine, as the index lists it (index slice #1242 §6): `gbench projects --json`. */
export interface ProjectEntry {
	/** The instance record's file name (`instances/<key>.json`) or the home dir's name; never re-hashed. */
	key: string;
	/** The folder's base name from its instance record, else the key (no git, no display name). */
	name: string;
	/** From the instance record; null when there is none. */
	folder: string | null;
	/** No instance record, or its folder no longer exists: no bench can run there. */
	folderGone: boolean;
	/** Records from a newer gbench: listed, never purged. */
	newer: boolean;
	/** A recorded pid that does not answer is `stopped`. */
	state: "running" | "stopped" | "gone";
	/** A run with status `running`, and the bench answered: a dead bench's stale row shows false. */
	graphRunning: boolean;
	port: number | null;
	/** `http://localhost:<port>/` when the port is known. */
	url: string | null;
	/** `status` as the run's header says it: `interrupted` when its thread waits; `unknown` when recorded as running and no bench answers. */
	lastRun: {
		graph: string;
		run: string;
		startedAt: string;
		status: RunStatus;
	} | null;
	runs: number;
	/** The home directory's size on disk. */
	bytes: number;
	/** app-project#1261: `server` with a langgraph.json in the folder or above it, `app` without; null when the folder is gone. */
	kind: "server" | "app" | null;
}

/** `GET /api/projects` and `gbench projects --json`: the bench home, its whole size on disk, every project home. */
export interface ProjectsAnswer {
	home: string;
	totalBytes: number;
	projects: ProjectEntry[];
}

/** One project's purge, as the index relays it. */
export type PurgeOlderResult = { key: string } & (
	| PurgeOlderData
	| { skipped: "newer" }
	| { error: string }
);

/** `POST /api/purge`: one result per project, a failure reported and the others done. */
export interface PurgeOlderAnswer {
	olderThan: string;
	results: PurgeOlderResult[];
}

/** `GET /_hub/ping`. */
export interface HubPing {
	version: string;
	pid: number;
	/** The bench home it lists: a CLI of another home (a test's) neither joins nor replaces it. */
	home: string;
	/** A dev build's sha (`GBENCH_BUILD`), so a dev CLI replaces a hub of another build at the same version. */
	build?: string;
}

export interface VerbAnswer {
	kind: string;
	address: string;
	data: unknown;
	truncated: boolean;
	next: string[];
	/** The output lines, rendered by the instance; Activity stores the first. */
	text: string;
	exit: ExitCode;
	/** Set by a verb whose answer changed something, an act on the page (a lab written, a send made), whatever its tries answered; never on a refusal or a dry run (see-graph#D28, call-labs D35 (5)). */
	acted?: true;
}

/** `GET /_instance/ping`. */
export interface InstancePing {
	folder: string;
	pid: number;
	/** Whether the instance was started with `GBENCH_ATTACH_AUTHORIZATION` (see-graph#D13, #D24); never its value. */
	authHeader: boolean;
	/** The instance's graph-bench version, compared at join (graph-bench-connect#D9, #D21); absent before 0.1.1. */
	version?: string;
	/** The source build a dev instance runs (`GBENCH_BUILD`, set by the dev-loop shim); absent for a release. */
	build?: string;
}

/** key-per-send#1251: the key and base URL a `resend` carries from the calling shell, for that act only; never stored. */
export interface SendKey {
	apiKey?: string;
	baseUrl?: string;
}

/** key-per-send#1251: whether the shell running a verb has `GBENCH_ANTHROPIC_API_KEY` (the brief's and doctor's `--json`). */
export type LabSendsWord = "set" | "not set";

// ---------- the read API (the page's, behind the page session; see-graph#D25) ----------

/** What the instance serves at `GET /api/state` and the page's frame reads (grounding#D30, #D20). */
export interface InstanceState {
	/** The project folder the instance was started in. */
	project: { folder: string; name: string };
	/** graph-bench-connect#D15, #D24: the project's `langgraph.json` and how to serve it; null when none was found. */
	langgraphConfig: LanggraphConfigState | null;
	/** The Agent Servers attached, each with its graphs. */
	servers: AgentServerState[];
	instance: {
		port: number;
		startedAt: string;
		version: string;
	};
	/** The newest runs, newest first: the selector's fields only, read from stored rows, nothing computed per run (recording#D7). */
	runs: RunListing[];
	/** The newest Activity rows, oldest first. */
	activity: ActivityRow[];
	/** The project's recording switch (recording#D1): on with the recording open, or off. */
	recording: RecordingSwitch;
}

/** Whether the bench records (recording#D1): one project-wide switch, off by default; also what the capture hook keeps. */
export interface RecordingSwitch {
	on: boolean;
	/** The open recording's id and start; absent when off. */
	id?: number;
	since?: string;
}

/** A recording (recording#D2): one start-to-stop session of the project, across its graphs, holding the runs started in it. */
export interface RecordingSummary {
	id: number;
	/** `rec <id>`, or `before recordings` for what was kept before recordings existed. */
	name: string;
	startedAt: string;
	/** Absent while it records. */
	endedAt?: string;
	live: boolean;
	runCount: number;
	graphs: string[];
	/** The bytes its runs keep in the records (calls, states, captures), approximate. */
	bytes: number;
	/** Its runs cut by its stop. */
	cut: number;
}

/** A run as the poll and the selector list it (recording#D7): stored fields only. */
export interface RunListing {
	graphId: string;
	name: string;
	threadId: string;
	status: RunStatus;
	threadStatus?: string;
	startedAt: string;
	endedAt?: string;
	/** The recording it belongs to; absent for none. */
	recording?: number;
	/** Started by the bench, or by another client (its `startedBy`). */
	byBench: boolean;
	startedBy: string;
	/** Its model calls, counted in the records. */
	calls: number;
	/** run-node#1247: the node a `run --node` started at. */
	startedAtNode?: string;
	/** Its own question, recorded only when the run ended on one. */
	interrupt?: RunInterrupt;
}

export interface LanggraphConfigState {
	configFile: string;
	language: "js" | "python";
	graphs: string[];
	startCommand: string;
}

export type ReachabilityState =
	| "up"
	| "reloading"
	| "cant-reach"
	| "unhealthy"
	| "needs-credentials";

/** A graph's state: its server's reachability, or `gone` when its server no longer serves it, kept with its history (see-graph#D12). */
export type GraphServingState = ReachabilityState | "gone";

/** The capture hook's state in one server (capture-hook#D29), the words `doctor` prints: `active`, `loaded` (no model call yet), `bypass`, `off`. */
export type ServerCaptureState = "active" | "loaded" | "bypass" | "off";

/** app-project#1261: the one "server" an app project's graphs hang on: no Agent Server, its runs built from captured calls. */
export const APP_RUNS_URL = "app:";
export const isAppServer = (server: { url: string }): boolean =>
	server.url === APP_RUNS_URL;

export interface AgentServerState {
	url: string;
	language: "js" | "python";
	up: boolean;
	state?: ReachabilityState;
	/** The hook's state in this server (field-017#D8); always sent by the instance. */
	capture?: ServerCaptureState;
	/** The bypass the hook reported, with `capture` `bypass` or `active` beside a bypass; null otherwise. */
	captureReason?: string | null;
	/** When this server was first attached (ISO); absent for rows from before 0.1.9 (field-019#D7). */
	attachedAt?: string;
	/** How it was attached: the URL given to gbench, the start probe, or `gbench attach` (field-019#D7). */
	attachedBy?: "argument" | "probe" | "attach";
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

export type RunStatus =
	| "pending"
	| "running"
	| "success"
	| "error"
	| "interrupted"
	| "timeout"
	/** The instance stopped while the run ran, and its server cannot say how it ended: settled once, never toggled. */
	| "unknown"
	/** Its recording stopped while it ran (recording#D4): what came after is not kept; the run itself went on. */
	| "cut";

/** How a run stands, as both sides say it: `cut`; `interrupted` while its thread waits on this run's own question; else its status. */
export function shownStatusOf(run: {
	status: RunStatus;
	threadStatus?: string;
	interrupt?: unknown;
}): RunStatus {
	if (run.status === "cut") return "cut";
	return run.threadStatus === "interrupted" && run.interrupt
		? "interrupted"
		: run.status;
}

export interface RunSummary {
	/** run-node#1247: the node a `run --node` started at. */
	startedAtNode?: string;
	/** grades#1252: the case the run ran. */
	case?: string;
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
	/** Its own question, recorded only when the run ended on one. */
	interrupt?: RunInterrupt;
	/** Where its calls come from (calls#D18, T14): the bench's stream, the thread's state, or no state kept by the server. */
	callsFrom: CallsFrom;
	/**
	 * D35: a bench run whose calls were (partly) read from its thread's state because the bench was down while it ran;
	 * `after` the last call read from its stream (`"0001"`), null when the first call was already read from state.
	 * Null when none was. The CLI's line: "calls after <after> read from its state: the bench was down while it ran".
	 */
	readFromState: { after: string | null } | null;
	/** The run's cost in dollars, null when no call is priced (cost-cache#D19); absent on the runs list for a run still running (field-019#D19), served by the run's own answer. */
	cost?: number | null;
	/** The share of the run's input read from the cache, 0 to 1, null with no input reported (cost-cache#D19); absent as `cost` is. */
	readShare?: number | null;
	/** The run's model calls counted by stop reason, per node in order of first call, the API's own words (field-019#D2). */
	stops?: Record<string, Record<string, number>>;
	/** The reasons present in `stops` that the bench's list calls abnormal, in order of first appearance (field-019#D13). */
	stopsAbnormal?: string[];
	/** The run's model calls counted by capture kind (field-019#D3). */
	captureCounts?: { exact: number; stream: number; state: number };
	/** The recording it belongs to (recording#D2); absent for none. */
	recording?: number;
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

/** A thread's address as a printed line carries it bare: the attached graph_id, the server's thread id. */
const BARE_THREAD_REF = /^[A-Za-z0-9_.-]+\/thread:[A-Za-z0-9_.-]+$/;

/**
 * How a waiting thread is resumed (see-graph#D15, #D21): a dynamic interrupt's answer is the agent's to choose, so
 * its line is a hint; a static one resumes as printed. `threadRef` is `<graph_id>/thread:<id>`.
 */
export function resumeLineOf(
	threadRef: string,
	interrupt: Pick<RunInterrupt, "kind">,
): string {
	// SECURITY.md: the thread id is the server's; one a command line cannot carry bare is never printed into one
	if (!BARE_THREAD_REF.test(threadRef))
		return "gbench resume … (a thread id no shell quoting carries: not runnable as printed)";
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
	error?: string;
	values?: unknown;
	worktree: string;
	commit: string;
}

export interface ActivityRow {
	seq: number;
	at: string;
	kind: "verb" | "event";
	/** Whether the row is an act: where the agent is, which the page says and never follows (see-graph#D28). */
	act: boolean;
	graphId?: string;
	run?: string;
	/** The lab a `lab` or `resend` act names, its graph and run then absent (call-labs#D15, D35 (5)). */
	lab?: string;
	/** The mark the row sets on its graph (see-graph#D28); null clears it; absent leaves it. */
	mark?: GraphMark | null;
	/** A verb row's command as the agent ran it (`gbench run review_js --input '@example'`); `text` is then its result (v4-F16). */
	command?: string;
	/** The experiment an experiment's act names (experiments#D21). */
	experiment?: ExperimentAct;
	/** On a lab's act that names no experiment, the one open now, `exp:<n>`: the lab was made for it, and its line leads there. */
	openExperiment?: string;
	/** An event the verb row that follows already says (an attach's per-graph rows): Activity reads them as that verb's one line (experience-fixes#D16, v2-F2). */
	saidByVerb?: true;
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
	/** Whether the API answered as a stream (US5, one-design#D7): false for a call made without streaming, shown as one reply `not streamed`; absent for a tool, a custom row, or a call whose way of answering is not known (a state call). */
	streamed?: boolean;
	/** First content − sent; absent when no chunk came, and for a call that is not streamed. */
	firstTokenMs?: number;
	/** `usage_metadata.input_tokens` (calls#D15). */
	inputTokens?: number;
	/** `usage_metadata.output_tokens`. */
	outputTokens?: number;
	/** The row's tags: `tool_use <name>` for each tool it asked for. */
	tags: string[];
	error?: string;
	/** A model call's tokens read from the cache (cost-cache#D19, #D21); absent for a tool or a custom row. */
	read?: number | null;
	/** A model call's tokens written to the cache. */
	written?: number | null;
	/** A model call's cost in dollars, null when not priced. */
	cost?: number | null;
	/** Why `cost` is null (cost-cache#D32: the "—" cell's tooltip). */
	costWhy?: CostWhy;
	/** The cost in its four parts, in dollars; absent when not priced. */
	dollars?: DollarsByKind;
	/** The task's id, when the capture hook saw the call. */
	taskId?: string;
	/** A model call's cache outcome (cost-cache#D15), null for a tool or a custom row. */
	outcome?: Outcome | null;
	/** A tool's output or a custom event's data, cut, for the row; a folded custom row's joined text or `kind × N`. */
	preview?: string;
	/** A custom row's kind: its data's `kind` (`text`), else its JSON type (large-state#D6). */
	customKind?: string;
	/** A custom row's events folded into it, when more than one (large-state#D6). */
	events?: number;
	source: CallSource;
	/** A model call's capture (capture-hook#D8): whether the hook saw it; absent for a tool or a custom row. */
	capture?: CallCapture;
	/** A model call's stop reason, the API's own word; null when it has no reply; absent for a tool or a custom row (field-019#D1). */
	stopReason?: string | null;
	/** Whether `stopReason` is an abnormal end, as the bench's list says (field-019#D13); the page keeps no list. */
	stopAbnormal?: boolean;
	/** An exact call's `output_config.effort`; absent otherwise (field-019#D9). */
	effort?: string;
}

/**
 * Where a model call's request and response come from (field-017#D7): `exact` a captured record (the bytes that went),
 * `stream` the stream's events (tools, tool_choice, thinking unknown), `state` an outside run's state (no request).
 */
export type CallCapture = "exact" | "stream" | "state";

/** What `show` and the page say of a call the hook did not see (US6). */
export const REQUEST_NOT_CAPTURED =
	"request not captured: tools, tool_choice, thinking unknown";

/** One attempt of a captured call: the SDK's retry sends the request again, each attempt its own. */
export interface CapturedAttempt {
	/** 0 for the first send, the SDK's `x-stainless-retry-count`. */
	retry: number;
	status?: number;
	error?: string;
	sentAt: string;
	tookMs?: number;
}

/** What the hook saw of a call beyond its request and response (capture-hook#D4, D24). */
export interface CapturedCallFacts {
	host: string;
	path: string;
	/** The last attempt's status, the one that answered. */
	status?: number;
	/** Every attempt, the first first; more than one means the SDK retried. */
	attempts: CapturedAttempt[];
	sentAt: string;
	/** Sent → first byte of the last attempt. */
	firstByteMs?: number;
	/** Sent → done of the last attempt. */
	tookMs?: number;
	/** LangGraph's task id, for display only (capture-hook#D23). */
	taskId?: string;
	/** `incomplete` when the hook's `done` never came, or the attempt's error. */
	error?: string;
	/** Headers after the hook's allowlist: every other value is `[redacted]`. */
	requestHeaders: Record<string, string>;
	responseHeaders: Record<string, string>;
}

/**
 * The tools a call could use (large-state#D7): the request's definitions when captured, else the names its context
 * and reply asked for in `tool_use` (LangChain does not stream the definitions).
 */
export type CallTools =
	| { from: "request"; definitions: unknown[] }
	| { from: "tool_use"; names: string[] };

/** How the context names its tools when they come from `tool_use` (large-state#D7). */
export const TOOLS_FROM_TOOL_USE =
	"tools (names from tool_use; definitions not captured)";

/** Where the cached prefix ends (large-state#D8): a visible marker's block, or the block the token counts infer. */
export interface CachedPrefixEnd {
	/** The block's address, as `Block.address`. */
	address: string;
	/** True when inferred from `cache_read_input_tokens + cache_creation_input_tokens`, no marker visible. */
	inferred: boolean;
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
	/** `tools`, `tool_choice`, `thinking or effort`; empty for a captured call, which carries them. */
	notInStream: string[];
	/** A captured call's request fields (capture-hook#D8): as sent, absent when the request did not set them. */
	toolChoice?: unknown;
	thinking?: unknown;
	/** `output_config.effort`. */
	effort?: string;
	/** Every other top-level request key beside `model`, `max_tokens`, `temperature`, `system`, `messages`, `tools`, `tool_choice`, `thinking`, `output_config`: `top_p`, `stop_sequences`, `stream`, `metadata`… */
	otherParams?: Record<string, unknown>;
}

/** The timing stored whole, ms from the run's start (calls#D16). */
interface CallTiming {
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
	/** The tools it could use (large-state#D7). */
	tools: CallTools;
	/** Where the cached prefix ends (large-state#D8); absent when the call neither read nor wrote. */
	cachedPrefixEnd?: CachedPrefixEnd;
	timing: CallTiming;
	stopReason?: string;
	/** `usage_metadata` and `response_metadata.usage`, as stored. */
	usage?: unknown;
	responseUsage?: unknown;
	/** The cache write's split, or "not reported" (cost-cache#D21); null with no usage. */
	split?: Usage["split"] | null;
	/** Why the call read, wrote or did not (cost-cache#D15); null when not followed live or a read. */
	cause?: Cause | null;
	/** Why the call has no cost, when it has none. */
	costWhy?: CallCost["why"];
	/** Where the output count came from (cost-cache#D10): "provider" when the stream's count was over. */
	outputFrom?: Usage["outputFrom"];
	/** The labs opened from this call, with their match verdict (call-labs#D25, #D27); composed by `instance/`. */
	labs?: CallLab[];
	/** Whether the hook saw this call (capture-hook#D8). */
	capture: CallCapture;
	/** What the hook saw beyond request and response; present when `capture` is not `not captured`. */
	captured?: CapturedCallFacts;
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

// ---------- usage, cost and cache (cost-cache#D10, #D15–#D21) ----------

/** A call's usage, read by its shape whatever path gave it (cost-cache §3 chat-events, #D10). */
export interface Usage {
	/** The whole input as reported (`input_tokens`): plain + read + written. */
	input: number | null;
	read: number;
	written: number;
	plain: number;
	output: number;
	/** The write's split, or not reported (Python streamed). */
	split: { fiveMin: number; oneHour: number } | "not reported";
	/** The provider's `inference_geo`, when it gives it. */
	inferenceGeo: string | null;
	/** `none`: no usage at all (a graph that keeps only parsed output). */
	reported: "whole" | "none";
	/** `provider` only where the stream's output was over-counted (cost-cache#D10). */
	outputFrom: "usage" | "provider";
}

/** Why a call has no cost (cost-cache §6). */
export type CostWhy =
	| "no price"
	| "no usage"
	| "no usage in state"
	| "model not in state";

/** A missing cost's why as the CLI and the page say it (cost-cache#D32): `no price`, `no price: model not in state`. */
export function noPriceWordsOf(why: CostWhy | undefined): string {
	return !why || why === "no price" ? "no price" : `no price: ${why}`;
}

/** A missing cost's words for its tooltip: its why, or "failed" for a call the provider refused, which has none (D15, §6). */
export function missingCostWordsOf(why: CostWhy | undefined): string {
	return why ? noPriceWordsOf(why) : "failed";
}

/** A call's cost (cost-cache §3 cost). */
export interface CallCost {
	/** Dollars, null when not priced. */
	cost: number | null;
	why?: CostWhy;
	/** The price tier: 2 when the prompt is over the model's second-tier threshold. */
	tier: 1 | 2;
	/** 1.1 when `inferenceGeo` is `us`. */
	geo: 1 | 1.1;
	/** A write priced as 5 min writes because its split was not reported. */
	splitNotReported: boolean;
	dollars?: DollarsByKind;
}

/** A cost in its parts, in dollars; they sum to it. Absent when not priced. */
export interface DollarsByKind {
	read: number;
	written: number;
	plain: number;
	output: number;
}

/** One node's line of `RunCost.perNode`. */
export interface NodeCost {
	/** The node path from the root, `["research", "think"]`. */
	path: string[];
	calls: number;
	/** Dollars, null when none of its calls is priced. */
	cost: number | null;
	/** Why `cost` is null: its first unpriced call's (cost-cache#D32, as `--cost` says it). */
	why?: CostWhy;
	/** Its share of the run's cost, 0 to 1 (D34). */
	share: number;
	dollars?: DollarsByKind;
	read: number;
	written: number;
	plain: number;
	output: number;
}

/** `GET /api/runs/:graphId/:run/cost` (cost-cache#D19, #D20). */
export interface RunCost {
	/** Dollars; 0 for a run with no call; null when no call is priced (D34). */
	cost: number | null;
	calls: number;
	/** How many calls had no price. */
	notPriced: number;
	input: number;
	output: number;
	/** Share of the input read from the cache, 0 to 1; null with no input. */
	readShare: number | null;
	/** An outside run, its usage read from its thread's state. */
	fromState: boolean;
	dollars?: DollarsByKind;
	/** Costliest first. */
	perNode: NodeCost[];
}

/** A call's cache outcome, from its usage alone (cost-cache#D15). */
export type Outcome =
	| "read"
	| "written"
	| "plain"
	| "double write"
	| "failed"
	| "no usage";

/** Why a call read, wrote or did not (cost-cache §3 cache, #D15), verbatim. */
export type Cause =
	| "first write of this prefix"
	| "an earlier block changed"
	| "the prefix expired"
	| "a parallel call wrote the same prefix"
	| "no marker"
	| "markers set below LangChain: not visible"
	| "below the model's minimum"
	| "unexplained";

/** One block of a call's request, in API order, for its cache bar; no text (cost-cache#D20). */
interface CacheBlock {
	/** As `Block.address`: `system[0]`, `messages[2].content[0]`. */
	address: string;
	role: Block["role"];
	type: Block["type"];
	/** Characters: the bar's width is drawing only, never a token count. */
	chars: number;
}

/** A `cache_control` part found in the call's request (cost-cache#D14, #D17). */
interface Marker {
	/** The index in `CacheCall.blocks` of the block the prefix ends with. */
	block: number;
	ttl: "5m" | "1h";
}

/** When a call ran, ms from the run's start (cost-cache#D5, G3-D16): sent · prompt read · thinking · answering · ended. */
export interface Timing {
	sentMs: number;
	/** The first chunk: the prompt read. */
	firstContentMs?: number;
	firstThinkingMs?: number;
	/** The first text: answering. */
	firstTextMs?: number;
	/** Absent while the call still answers. */
	endedMs?: number;
}

/** A parallel double write (cost-cache#D16). */
export interface DoubleWrite {
	/** The group's calls, first sent first (`0002`); the first kept `written`. */
	calls: string[];
	/** The part they wrote in common. */
	prefixTokens: number;
	/** The part is split by characters, not counted. */
	approximate?: true;
	/** The sum of the later calls' writes. */
	writtenTwice: number;
	/** Their writes' cost, null when not priced. */
	cost: number | null;
}

/** A cache rule a call's visible markers break (cost-cache#D17). */
export type CacheRule =
	| "more than four markers"
	| "a 1 h marker after a 5 min one"
	| "a marker past the 20-block lookback";

export interface RuleBroken {
	call: string;
	rule: CacheRule;
	/** What was found, short: `five markers`. */
	found: string;
}

/** One model call on the Cache tool (cost-cache §3 cache). */
export interface CacheCall {
	/** `0001`. */
	call: string;
	/** The node path from the root, for the node filter. */
	path: string[];
	state: CallState;
	outcome: Outcome;
	cause: Cause | null;
	/** With "an earlier block changed": the first block that differs from the node's previous call, `messages[0].content[0]`. */
	changedBlock?: string;
	/** A failed call's failure, the provider's words (cost-cache#D15, §6); absent otherwise. */
	error?: string;
	/** As reported; `input` null with no usage. */
	input: number | null;
	/** Null with no usage (a failed call): missing, never 0 (V3-4). */
	read: number | null;
	written: number | null;
	plain: number | null;
	/** Empty for an outside run (not followed live). */
	blocks: CacheBlock[];
	markers: Marker[];
	/** Null for an outside run. */
	timing: Timing | null;
	cost: CallCost;
	split: Usage["split"];
}

/** A call's cause as the CLI and the page both say it: `an earlier block changed: system[1]`; null with none. */
export function causeWordsOf(
	call: Pick<CacheCall, "cause" | "changedBlock">,
): string | null {
	if (!call.cause) return null;
	return call.changedBlock ? `${call.cause}: ${call.changedBlock}` : call.cause;
}

/** `GET /api/runs/:graphId/:run/cache?node=` (cost-cache#D19, #D20): its sums over the calls shown. */
export interface CacheRun {
	/** Share of the input read, 0 to 1; null with no input. */
	share: number | null;
	read: number;
	written: number;
	plain: number;
	/** The calls shown's cost in dollars, the meter's (D34); null when none is priced. */
	cost: number | null;
	/** What cache reads saved against the full input price, in dollars; null when none is priced. */
	saved: number | null;
	/** The write premium paid over the input price, in dollars; null when none is priced. */
	onWrites: number | null;
	/** False for an outside run: "not followed live: no markers, no cause, no timeline". */
	followedLive: boolean;
	calls: CacheCall[];
	doubleWrites: DoubleWrite[];
	rulesBroken: RuleBroken[];
}

/** What a tool says of a run with no model call, by where its calls come from (calls#D18, V4-6); Calls, Cost and Cache alike (V4-3, D7). */
export function noCallWordsOf(callsFrom: CallsFrom): string {
	switch (callsFrom) {
		case "stream":
			return "no model call in this run yet";
		case "state":
			return "no model call kept in its state";
		case "no-state":
			return "no state kept by the server";
		case "pending":
			return "its calls are read from its state when it ends";
		default: {
			const unknownSource: never = callsFrom;
			throw new Error(`calls from an unknown source: ${String(unknownSource)}`);
		}
	}
}

// ---------- call labs (call-labs#D13–#D16, #D23, #D25) ----------

/** How a lab's file changed against its parent (call-labs#D3): named apart so a whitespace edit is never read as a text one;
 * `fill`, a part the stream did not carry written in (call-labs#D14), never a change of what was sent. */
export type LabChangeKind =
	| "text"
	| "whitespace only"
	| "line endings only"
	| "fill";

/** A round's send: a `resend`'s tries, or an `--ask` of one try (call-labs#D21). */
export type TryKind = "try" | "ask";

/** Where a try stands. */
export type TryStatus = "sending" | "answered" | "failed";

/** The match check (call-labs#D16): the lab's rebuilt input against the call's, as the API reported both. */
export type MatchVerdict =
	| { verdict: "matches" }
	| { verdict: "differs"; byTokens: number }
	| { verdict: "nothing to compare"; why: string };

/** A match verdict as the CLI and the page say it (call-labs#D16). */
export function matchWordsOf(match: MatchVerdict): string {
	switch (match.verdict) {
		case "matches":
			return "matches";
		case "differs":
			return `differs by ${match.byTokens} tokens: something is missing (tools, system, thinking)`;
		case "nothing to compare":
			return `nothing to compare: ${match.why}`;
	}
}

/** A lab as `CallDetail.labs` lists it (call-labs#D27). */
export interface CallLab {
	name: string;
	/** Absent before its first send. */
	match?: MatchVerdict;
}

/** What a lab was opened from (call-labs#D14, #D24): a call, a variant, or nothing (`--new`). */
export type LabSource = (
	| { from: "call"; address: string; graphId: string; node: string; n: number }
	| { from: "variant"; variant: string }
	| { from: "new" }
	// from-request#1255: a Messages body captured elsewhere, its file's basename
	| { from: "request"; file: string }
) & {
	/** `--case`: the case it is, when each version has labs of its own; else its own name. */
	case?: string;
};

/** One file's change against the variant's parent (call-labs#D14). */
export interface LabFileChange {
	/** The file's name in the lab's folder, `messages[0].content[0].user.md`. */
	file: string;
	change: LabChangeKind;
	/** Equal for the same edit of the same text; absent before this version. */
	edit?: string;
}

/** One row of `GET /api/labs`, newest first. */
export interface LabSummary {
	name: string;
	/** `lab:<name>` (call-labs#D15). */
	address: string;
	source: LabSource;
	created: string;
	/** Dollars spent by every send of the lab, its free tries included. */
	spent: number;
	/** The lab's latest match verdict, absent before its first send. */
	match?: MatchVerdict;
	/** A failed call's error, the lab opened with no baseline (call-labs §6). */
	error?: string;
	/** What the lab holds only approximately, when it does: `approximate: request not captured: …` (capture-hook#D9, US6). */
	note?: string;
	/** The source call's capture kind (field-019#D4); absent for a variant or new source, which inherit their parent's. */
	capture?: CallCapture;
	variantCount: number;
	roundCount: number;
}

/** A lab's variant: one snapshot of its files (call-labs#D14). */
interface LabVariant {
	name: string;
	/** `v:<name>`. */
	address: string;
	/** The variant its files started from; absent for a baseline from a call. */
	parent?: string;
	why?: string;
	changes: LabFileChange[];
	match?: MatchVerdict;
	created: string;
}

/** One check's mark on one try, as the experiment it was sent under counts it; every mark when it was sent under none. */
export interface TryGrade {
	check?: string;
	by: string;
	pass: boolean;
}

/** One try of a round (call-labs#D17, #D21). */
export interface LabTry {
	/** `v:<variant>/t:<n>`, or `v:<variant>/t:<n>/ask:<k>` for an ask. */
	address: string;
	n: number;
	kind: TryKind;
	/** An ask's question. */
	question?: string;
	status: TryStatus;
	/** ISO times. */
	sentAt?: string;
	firstContentMs?: number;
	tookMs?: number;
	/** The answer's text, whole. */
	reply?: string;
	/** The API's response JSON, as received. */
	response?: unknown;
	usage?: Usage;
	/** Dollars, null when not priced. */
	cost: number | null;
	error?: string;
	grades?: TryGrade[];
	/** Its number within its version, the one a pair calls it by; absent for an ask and outside an experiment. */
	call?: number;
	/** The comparisons that read its reply, `compare:<n>`, oldest first. */
	readBy?: number[];
}

/** One round: one `resend` of one variant, or one `--ask` (call-labs#D7). */
export interface LabRound {
	variant: string;
	round: number;
	kind: TryKind;
	/** When its first try was sent (ISO). */
	at: string;
	tries: LabTry[];
	/** Its tries' cost summed; null when none is priced. */
	cost: number | null;
}

/** A `show v:<variant> --read <paths>` the agent made, the page's "as read" (call-labs#D22, #D26). */
export interface LabRead {
	variant: string;
	paths: string[];
	at: string;
}

/** `GET /api/labs/:name`. */
export interface LabDetail extends LabSummary {
	/** The call's model, for the round panel's header. */
	model?: string;
	variants: LabVariant[];
	/** Oldest first. */
	rounds: LabRound[];
	reads: LabRead[];
}

/** `GET /api/labs`. */
export interface LabList {
	labs: LabSummary[];
}

/** A block of a variant's context with its change against the parent (call-labs#D26). */
export interface LabBlock extends Block {
	/** Absent when unchanged. */
	change?: LabChangeKind;
	/** The parent's text of a changed block, for the diff; absent for a fill. */
	parentText?: string;
	/** The lab's own file this block draws (`tools.json`, `format.json`), not a block of the request's context. */
	file?: string;
}

/** One parameter's change against the parent variant. */
export interface LabParameterChange {
	key: string;
	before?: unknown;
	after?: unknown;
}

/** `GET /api/labs/:name/variants/:variant/context`. */
export interface LabContext {
	variant: string;
	parent?: string;
	/** `params.json` as sent: every top-level key but `system`, `messages`, `tools`. */
	parameters: Record<string, unknown>;
	/** Files still `"missing: not in the stream"`, left out of what is sent. */
	missing: string[];
	blocks: LabBlock[];
	/** Each `params.json` key changed against the parent (call-labs#D26, v2-F12); absent `before`: added, absent `after`: removed. */
	parameterChanges?: LabParameterChange[];
	/** The request body as it was sent (`"stream":true` first, call-labs#D10), parsed: the round's raw mode (D26); an ask's round, the ask's own body. */
	sent?: unknown;
}

/** The copy route's answer (call-labs#D6, #D23): a context up to a block, sendable or not; copied either way (D35). */
export type ContextCopy =
	| {
			sendable: true;
			headers: Record<string, string>;
			body: unknown;
			/** What the copy added to make it sendable: a first user turn, a placeholder `tool_result`. */
			added: string[];
	  }
	| {
			sendable: false;
			/** Why: "tools not in the stream" (D35). */
			why: string;
			headers: Record<string, string>;
			body: unknown;
			added: string[];
	  };

// ---------- experiments (experiments#D2, #D10, #D13, #D15, #D16, #D21, #D34) ----------

/** A trigger of `involve: on [...]` (experiments#D15): `budget <share>` once the question's spend first reaches that share. */
export type InvolveTrigger =
	| { trigger: "keep" }
	| { trigger: "out-of-mandate" }
	| { trigger: "against-good" }
	| { trigger: "budget"; share: number };

/** When the human is brought in (experiments#D4, #D15), a closed union of the mandate's modes. */
export type InvolveMode =
	| { mode: "together" }
	| { mode: "at-end" }
	| { mode: "every rounds"; rounds: number }
	| { mode: "every dollars"; dollars: number }
	| { mode: "on"; triggers: InvolveTrigger[] };

function involveTriggerWordsOf(trigger: InvolveTrigger): string {
	switch (trigger.trigger) {
		case "keep":
		case "out-of-mandate":
		case "against-good":
			return trigger.trigger;
		case "budget":
			return `budget ${trigger.share}`;
	}
}

/** An involvement as the mandate file writes it and the page shows it (experiments#D10): `every 2 rounds`, `on [keep, budget 0.5]`. */
export function involveWordsOf(involve: InvolveMode): string {
	switch (involve.mode) {
		case "together":
		case "at-end":
			return involve.mode;
		case "every rounds":
			return `every ${involve.rounds} rounds`;
		case "every dollars":
			return `every $${involve.dollars}`;
		case "on":
			return `on [${involve.triggers.map(involveTriggerWordsOf).join(", ")}]`;
	}
}

/** A peer the mandate names (experiments#D6, #D10). */
interface MandatePeer {
	name: string;
	/** What it looks for, the file's `looks_for`. */
	looksFor: string;
}

/** One thing asked of one reply: a criterion a judge grades from 1 to 10 (the compare spec §2), or a script's check, pass or fail. */
export interface MandateCheck {
	name: string;
	/** The file's `asks`, or `passes_when`. */
	passesWhen: string;
	/** Who grades it: an LLM reading both answers (`pairwise`), each alone (`single`), or the bench's script. */
	grader: Grader;
	/** Must not get worse: the version clearly worse on it breaches it. */
	guardrail?: true;
	/** A script gbench runs on every pair it draws, `<name>` of the project's checks folder or a built-in, with its argument. */
	script?: string;
	/** A judged criterion's anchors, grade 1 first: graded 1 to 5 by them. */
	scale?: string[];
	/** What its single grader is told beside the question. */
	brief?: string;
	/** A bar read beside the verdict, never blocking a keep. */
	threshold?: { min?: number; share: number };
	/** A judged criterion's examples of a level, shown to its judges. */
	examples?: { text: string; grade: number; why: string }[];
}

/** A part of a draft the person agrees to; the rubric is the comparisons', held as a series beside the mandate. */
export type SetupPart = "cases" | "rubric" | "budget" | "involve";

/** A draft's steps, in their fixed order: each set by the agent, shown on the page, closed by the person's ok; the last ok is the yes. */
export type WizardStep = "cases" | "rubric" | "mandate" | "start";

/** The person's ok on a step, in their words, as the agent recorded it. */
export interface StepOk {
	step: WizardStep;
	words: string;
	at: string;
}

/** The mandate (experiments#D2, #D10), parsed; in a draft, the parts set so far. */
export interface Mandate {
	question: string;
	/** The reply's paths read first, `response.content[0].text`. */
	read: string[];
	/** Dollars, across the question's experiments (experiments#D3, #D14); 0 while a draft has none. */
	budget: number;
	involve: InvolveMode;
	/** Kept versions confirmed: asked after each keep (default), run by the agent, or not; samples a case each side. */
	confirm?: { mode: "ask" | "auto" | "off"; samples: number };
	peers: MandatePeer[];
	/** What versions are compared with: in a draft, the cases' own name (`of`), never set apart; running, a kept version. */
	baseline?: string;
	/** The cases, named: `of` the tuning ones, `testOf` the test ones, each `tag:<tag>` or a lab; counts are their labs. */
	cases?: {
		count: number;
		testCount: number;
		source?: string;
		of?: string;
		testOf?: string;
	};
	/** Each part set, with its one-line why; absent on an experiment from before drafts, whose parts were all agreed. */
	parts?: Partial<Record<SetupPart, string>>;
	/** The self-check before any version; false only when the person waived it. */
	selfCheck?: false;
	/**
	 * What every compare of the experiment reads, given once: the reader of `--replies` by name, the `--sources` folder by
	 * its real path. Set in the draft, by flags or the setup file, or by the first compare that gives them; a flag overrides.
	 */
	given?: { replies?: string; sources?: string };
	/**
	 * The last `--checks-only` run on this experiment's rubric: each script's pass counts, the two versions named, a guardrail's
	 * state. Only these figures, never a comparison: the start page shows them on the rubric's cards.
	 */
	dryRun?: DryRun;
	/** The part the agent set last: the start page's step it shows the agent at. */
	touched?: SetupPart;
	/** The person's ok on each closed step, in order; the open step is the first without one. */
	oks?: StepOk[];
}

/** The last dry run's figures: `a` and `b` as the versions were named, a guardrail's state beside its counts. */
export interface DryRun {
	at: string;
	/** The rubric's number it ran under: a card shows the figures only while that rubric is the one shown. */
	rubric: number;
	a: string;
	b: string;
	checks: {
		name: string;
		/** The check as it ran, script with its argument and whether it gated: a changed check shows no figures. */
		script: string;
		isGuardrail?: true;
		a: { count: number; of: number };
		b: { count: number; of: number };
		guardrail?: "held" | "breached" | "not checked";
	}[];
}

/** A rubric as it was agreed or proposed, whole. */
export interface MandateRubric {
	/** What good means; with criteria, their questions on one line. */
	good: string;
	/** Its criteria; absent when `good` is a plain sentence. */
	checks?: MandateCheck[];
	/** The project's own instructions to the judge, whole, and their name, `coach@3f2a`. */
	judge?: { name: string; text: string };
	at: string;
	/** The human's: they asked for it, or said yes. */
	humanWords?: string;
	/** The agent's, when it proposed it. */
	why?: string;
}

/** An experiment's stored state (experiments#D13). */
export type ExperimentStoredState = "draft" | "agreed" | "ended";

/** An experiment's state as shown (experiments#D35 (4)); the page words "paused" and "waiting for the human" as "paused by you" and "waiting for you". */
export type ExperimentState =
	| "draft"
	| "running"
	| "paused"
	| "waiting for the human"
	| "budget reached"
	| "ended";

/** An experiment's event (experiments#D13). */
export type ExperimentEventKind =
	| "agreed"
	| "asked"
	| "answered"
	| "paused"
	| "continued"
	| "stop"
	| "flag"
	/** `--against`: what the next versions are compared with; its text a version's key. */
	| "against"
	/** The rubric changed; its text the human's words. */
	| "rubric"
	| "ended"
	/** `exp:<n> --reopen`: an ended one running again. */
	| "reopened"
	/** `--version v12 --targets …`: the criteria a version targets; its text `{"version","targets"}` (criterion-verdicts#D3). */
	| "targets"
	/** A running experiment's budget or involvement raised or changed, with the person's words. */
	| "mandate changed";

/** Who wrote an event or a verdict: the agent, the page (Pause, Continue) or a peer by its name. */
export type ExperimentActor = "agent" | "page" | { peer: string };

export interface ExperimentEvent {
	kind: ExperimentEventKind;
	/** The words, the question asked, a stop's or a flag's reason. */
	text?: string;
	by: ExperimentActor;
	/** The round it followed, when any. */
	round?: number;
	at: string;
}

/** A verdict's kind (experiments#D16); `ask`, the main agent's only: it cannot go on without the human. */
export type VerdictKind = "keep" | "drop" | "next" | "ask";

/** Filed without the human's words: a keep and an `ask` wait for them, every verdict under `together`; the rest holds at once (experiments#D16). */
export type VerdictState = "held" | "waiting";

export interface ExperimentVerdict {
	/** The variant's name. */
	variant: string;
	kind: VerdictKind;
	/** What holds, as filed. */
	what: string;
	/** The next move it proposes (`--then`). */
	nextMove?: string;
	/** What the agent had proposed, when the human decided otherwise. */
	proposed?: VerdictKind;
	by: "agent" | { peer: string };
	/** The human's words given with `--agreed`. */
	agreedWords?: string;
	state: VerdictState;
	at: string;
}

/** The human's words as the agent recorded them (experiments#D20), shown as a quote with its time. */
export interface HumanWords {
	/** What they answered: the mandate's agreement, a question, a verdict's yes. */
	on: "agreement" | "answer" | "verdict";
	words: string;
	/** The agent's question, for an answer; absent when the human spoke unasked. */
	asked?: string;
	/** The variant a verdict's yes is on, or of the round an answer followed. */
	variant?: string;
	/** The round of that variant an answer followed (`ExperimentRound.round`), when any. */
	round?: number;
	at: string;
}

/** The page's pause flag (experiments#D5, #D23). */
interface ExperimentPause {
	paused: boolean;
	/** When it was last set or lifted. */
	at?: string;
}

/** A round's dot on the timeline (experiments#D16). */
export type RoundDotKind = "kept" | "dropped" | "open" | "baseline";

/** A round's decision: its latest held agent verdict (experiments#D16); "agent and human" when it carries the human's words. */
interface RoundDecision {
	kind: VerdictKind;
	what: string;
	by: "agent" | "agent and human";
}

/** One grader's count on a round, per check (ideas-and-judge#1265). */
export interface RoundGrades {
	by: string;
	/** The rubric's check; absent for an overall grade. */
	check?: string;
	pass: number;
	graded: number;
	/** How many replaced the same grader's earlier one. */
	regraded?: number;
}

/** One round of an experiment (experiments#D15, #D24). */
export interface ExperimentRound extends RoundFigures {
	lab: string;
	variant: string;
	/** The variant's `why`; absent for none, and for a re-import's own. */
	why?: string;
	/** What its variant changed, as one key (`editOf`). */
	edit?: string;
	/** A lab's recorded call, sent unchanged. */
	baseline?: true;
	/** The variant's own match verdict ("differs by N tokens"). */
	match?: MatchVerdict;
	round: number;
	kind: TryKind;
	/** When its first try was sent (ISO). */
	at: string;
	/** Its tries not answered yet, when any. */
	sending?: number;
	/** How many tries it sent. */
	tryCount: number;
	cost: number | null;
	dot: RoundDotKind;
	decision?: RoundDecision;
	/** The peers' held verdicts on its variant. */
	peers: ExperimentVerdict[];
	/** Each mandate peer, filed (a held verdict on its variant) or not; absent with no peers (exp-reading#1249). */
	peersFiled?: { name: string; filed: boolean }[];
	/** exp-reading-3#1253: the round's try grades since the agreement, per grader and check, newest per target; absent on ask rounds and under --by. */
	grades?: RoundGrades[];
	/** Two held verdicts on it that differ, the agent's included (experiments#D35 (8)). */
	disagreement: boolean;
}

/** The rounds that ran on one call, under one header `<graph> · <run> · <node> <call> ↗` (experiments#D24, #D35 (7)); a lab opened `--new` has no call. */
export interface ExperimentCallRounds {
	lab: string;
	/** The case it is in a comparison, as its pairs say it; absent where that is the lab itself. */
	case?: string;
	/** The call's address the lab was opened from. */
	call?: string;
	graphId?: string;
	run?: string;
	node?: string;
	/** The call's number in its node, 1-based. */
	n?: number;
	rounds: ExperimentRound[];
}

/** One row of `GET /api/experiments`, newest first (experiments#D34). */
export interface ExperimentSummary {
	/** `exp:<n>` (experiments#D35 (9)). */
	id: string;
	question: string;
	state: ExperimentState;
	/** The question's spend across its experiments, summed when read (experiments#D14). */
	spent: number;
	/** This experiment's own part of it, when others on the question spent too. */
	spentHere?: number;
	budget: number;
	opened: string;
	agreedAt?: string;
	ended?: string;
	roundCount: number;
	keptCount: number;
	/** What needs the human now: a question first, then a judging of theirs not finished, then a decision, a kept version that new answers found worse among the decisions; whether sends stop for it (`state` "waiting for the human") or go on. */
	waitsForHuman?: "question" | "judging" | "decision" | "yes";
	/** The labs its rounds were sent on: where the page finds the experiment a `v:<variant>` was sent in. */
	labs: string[];
}

/** exp-spend: the question's whole-graph runs, started by the bench while one of its experiments was open (`--no-exp` left out). Reported, not held to the budget. */
export interface RunSpend {
	/** Dollars over the priced calls. */
	spent: number;
	runs: number;
	/** Runs with a call no price covers, so `spent` may be short of the truth. */
	unpriced: number;
}

/** `GET /api/experiments`; `labsOutside`, the labs none of whose rounds is under an experiment (experiments#D35 (6)). */
export interface ExperimentList {
	experiments: ExperimentSummary[];
	labsOutside: string[];
}

/** `GET /api/experiments/:id` (experiments#D34). */
export interface ExperimentDetail extends ExperimentSummary {
	/** exp-spend: the question's runs, reported beside the lab spend (`spent`), not held to the budget. */
	runSpend: RunSpend;
	/** The peer it was read `--by`, what it may not see left out. */
	reader?: string;
	mandate: Mandate;
	/** Every rubric, the one in force last (in a draft, the one to agree); one the agent proposes since. */
	rubrics: MandateRubric[];
	rubricProposed?: MandateRubric;
	/** The cases its versions were tried on, of every case it has: the same count as `show '@exp'`. */
	cases: { tried: number; of: number };
	/** Its start: the parts, the steps to running. */
	setup: ExperimentSetup;
	pause: ExperimentPause;
	/** Rounds grouped by the call they ran on, oldest first. */
	calls: ExperimentCallRounds[];
	verdicts: ExperimentVerdict[];
	events: ExperimentEvent[];
	humanWords: HumanWords[];
	/** What the agent read of its variants' replies, oldest first. */
	reads: LabRead[];
	/** Differs whenever `GET /api/experiments/:id/comparisons` would, an answered try aside; no time. Absent while nothing was sent. */
	comparisonsAt?: string;
}

/** What an experiment's Activity row is (experiments#D21); `round`, a send under it, so its line leads to the experiment. */
type ExperimentActKind =
	| "experiment"
	| "round"
	| "verdict"
	| "stop"
	| "pause"
	| "continue";

/** An Activity row's experiment (experiments#D21): `needsHuman` marks the Experiments entry. */
export interface ExperimentAct {
	/** `exp:<n>`. */
	id: string;
	act: ExperimentActKind;
	needsHuman: boolean;
}

// ── State answers (graph-bench-state#D7, #D19) ───────────────────────────
// Every state answer in `--json` has this shape; `items` are the lines the text form prints.

/** The kind of a state answer (graph-bench-state#D19). */
export type StateAnswerKind =
	| "state-steps"
	| "state-step"
	| "path-history"
	| "found"
	| "mismatches"
	| "channel-schema"
	| "thread-runs"
	| "channel-log"
	| "context-diff"
	| "value";

/** What a bounded answer left out (graph-bench-state#D5, #D20). */
interface StateTruncation {
	path: string;
	total: number;
	shown: number;
}

/** One state answer; `address` per graph-bench-state#D6/#D18, `next` ranked, most likely first. */
export interface StateAnswer<
	K extends StateAnswerKind = StateAnswerKind,
	I = StateItemOf<K>,
> {
	address: string;
	kind: K;
	summary: string;
	items: I[];
	truncated: StateTruncation | null;
	next: string[];
	/** `--state`: each channel the run changed, counted, first (graph-bench-field-fixes#D2, #D12) */
	changed?: RunChannelChange[];
	/** `--state`: each channel a subgraph changed, under its parent node (graph-bench-field-fixes-2#D4, #D5) */
	subgraphChanged?: SubgraphChannelChange[];
	/** `--state`: the channels of tier "other" folded, counted; `--all` lists them in `changed` (graph-bench-large-state#D1, #D4) */
	otherChanged?: number;
	/** `--state`: the steps whose tasks wrote no channel, folded; `--steps` unfolds them (graph-bench-field-fixes#D2) */
	folded?: { steps: number; nodes: string[] };
}

/** One channel a run changed: its observed diff counted, the nodes that wrote it (graph-bench-field-fixes#D2, #D12). */
export interface RunChannelChange {
	channel: string;
	/** `3 items added`, `2 keys changed`, `value replaced`, `removed` */
	summary: string;
	writers: string[];
}

/** What a subgraph's first write was diffed against: the parent's channel at the end of turn N (graph-bench-field-fixes#D11). */
export interface ChangeBaseline {
	turn: number;
}

/** How a channel changed at a step, as observed (graph-bench-state#D2, #D4). */
export type ChannelChangeKind =
	| "items added"
	| "value replaced"
	| "items changed"
	| "keys changed"
	| "set";

/** One item of a list (keyed `[id=r1]`, a repeat `[id=r1#2]`) or one key of an object (`.key`) that changed (graph-bench-field-fixes-2#D2, #D7). */
export interface ItemChange {
	step: string;
	how: "added" | "removed" | "changed";
	/** the item's value after; before, when removed */
	value: unknown;
}

/** A channel a subgraph changed in one run, and whether its parent took it up (graph-bench-field-fixes-2#D4, #D9). */
export interface SubgraphChannelChange {
	/** the subgraph's node path, `offer_phase` or `outer › inner`, `#<id>` for a parallel instance */
	subgraph: string;
	namespace: string;
	channel: string;
	summary: string;
	/** each node that wrote it in the subgraph, with how many of its runs did */
	writers: { node: string; runs: number }[];
	/** the parent's change to the channel after the subgraph ran; null: unchanged */
	parent: { summary: string; writers: string[] } | null;
}

/** One channel changed at a step. */
export interface ChannelChange {
	channel: string;
	change: ChannelChangeKind;
	/** characters of the new value's JSON */
	size: number;
	/** the task (node) whose result wrote it; null when the server gave none */
	writer: string | null;
	/** list diffs keyed by `id`/`key`/`uuid`/`seq`, or by index */
	keyedBy?: string | null;
	summary: string;
	/** a subgraph's first write against the previous turn's value; null against absent (graph-bench-field-fixes#D11) */
	baseline?: ChangeBaseline | null;
}

/** `state-steps` / `state-step`: one checkpoint's step (US1, US4). */
interface StateStepItem {
	address: string;
	step: number;
	namespace: string;
	source: string | null;
	nodes: string[];
	changes: ChannelChange[];
	next: string[];
	/** `--node`: the task's input and result */
	input?: unknown;
	result?: unknown;
}

/** `path-history`: one step that touched a path (US2). */
export interface PathChangeItem {
	address: string;
	run: string;
	turn: number;
	step: number;
	writer: string | null;
	change: ChannelChangeKind;
	old: unknown;
	new: unknown;
	baseline?: ChangeBaseline | null;
	/** a list's or an object's changes item by item; absent for a scalar (graph-bench-field-fixes-2#D2) */
	items?: ItemChange[];
	/** the change in the shape its values call for (graph-bench-large-state#D2, #D4) */
	shape: DiffShape;
}

/** `found`: where a text first appeared (US3). */
interface FoundItem {
	address: string;
	step: number;
	path: string;
	excerpt: string;
}

/** `mismatches`: a value against the declared state schema (US6). */
export interface MismatchItem {
	address: string;
	step: number;
	path: string;
	rule: "type" | "enum" | "required";
	expected: string;
	actual: string;
}

/** `channel-schema`: a channel as declared (US7). */
export interface ChannelSchemaItem {
	address: string;
	channel: string;
	/** the declared type, or "not declared" */
	type: string;
	role: "input" | "output" | "input/output" | "internal";
	description: string | null;
}

/** A ranked change without its values, for a thread's runs. */
type SlimRankedChange = Pick<
	RankedChange,
	"channel" | "tier" | "size" | "summary"
> & { shapeKind: DiffShape["shape"] };

/** `thread-runs`: one run on a thread (US9). */
export interface ThreadRunItem {
	address: string;
	run: string;
	turn: number;
	status: string;
	input: string;
	channelsChanged: string[];
	/** the run's changes ranked, slim: no values (`--changed` reads them), so a thread's runs all fit the cap */
	changes: SlimRankedChange[];
	/** a thread's first run: the channels it started with; its changes are not counted (graph-bench-large-state#D3) */
	seeding: Seeding | null;
	calls: number;
	tokens: number | null;
	costUsd: number | null;
	ms: number | null;
}

/** `context-diff`: one message added, removed or changed (US5, graph-bench-state#D23). */
export interface ContextDiffItem {
	address: string;
	change: "added" | "removed" | "changed" | "same";
	index: number;
	role: string;
	messageId: string | null;
	blocks: {
		change: "added" | "removed" | "changed";
		type: string;
		text: string;
	}[];
}

/** `value`: one value at an address. */
interface ValueItem {
	address: string;
	path: string;
	value: unknown;
}

type StateItemOf<K extends StateAnswerKind> = K extends
	| "state-steps"
	| "state-step"
	? StateStepItem
	: K extends "path-history"
		? PathChangeItem
		: K extends "found"
			? FoundItem
			: K extends "mismatches"
				? MismatchItem
				: K extends "channel-schema"
					? ChannelSchemaItem
					: K extends "thread-runs"
						? ThreadRunItem
						: K extends "channel-log"
							? ChannelWrite
							: K extends "context-diff"
								? ContextDiffItem
								: ValueItem;

// ── The State tool's view (graph-bench-state#D11, US10) ───────────────────
// `GET /api/state/:graphId/:run`: the run's thread, each run's steps as `State.steps` reads them, the channels as
// `State.schema` declares them and the run's mismatches as `State.check` finds them; the page only draws it.

/** One channel changed at a step, with the value before and after (the page diffs them by JSON path, D4). */
export interface StateViewChange extends ChannelChange {
	old: unknown;
	new: unknown;
	/** the step that wrote it (the root step, for a run's change) */
	step: number;
}

/** One finished task at a step: its node and the channels its result wrote (graph-bench-state#D2). */
interface StateViewTask {
	taskId: string;
	node: string;
	wrote: string[];
}

/** One checkpoint's step (graph-bench-state#D18 for its address). */
export interface StateViewStep {
	address: string;
	step: number;
	/** The run's own step this one ran in; its own number at the root. */
	rootStep: number;
	/** "" the root; a subgraph's namespace otherwise */
	namespace: string;
	source: string | null;
	nodes: string[];
	next: string[];
	checkpointId: string;
	tasks: StateViewTask[];
	changes: StateViewChange[];
}

/** One run of the thread, in turn order. */
export interface StateViewRun {
	address: string;
	run: string;
	turn: number;
	status: string;
	startedAt: string;
	input: unknown;
	calls: number;
	costUsd: number | null;
	/** the share of its input read from the prompt cache, 0–1; null with no model call */
	readShare: number | null;
	ms: number | null;
	steps: StateViewStep[];
	/** each channel the run changed, its value before the run and after it, its last writer */
	changes: StateViewChange[];
	/** the run's changes ranked and shaped (graph-bench-large-state#D1, #D2); a seeding run's are its channels set, not counted as changes */
	ranked: RankedChange[];
	/** each subgraph's changes, ranked, in the order the subgraphs ran */
	rankedSubgraphs: RankedSubgraphChange[];
	/** set on a thread's first run (graph-bench-large-state#D3) */
	seeding: Seeding | null;
}

export interface RunStateView {
	address: string;
	graphId: string;
	threadId: string;
	/** the run asked for */
	run: string;
	/** the thread's runs, oldest first; one when the run is alone on its thread */
	runs: StateViewRun[];
	channels: ChannelSchemaItem[];
	/** the declared state schema's raw JSON per channel, for the channel drawer; null when none was read */
	declared: Record<string, unknown> | null;
	/** the asked run's last-step mismatches against the declared schema */
	mismatches: MismatchItem[];
	/** whether the records hold checkpoint state for the run (runs recorded before it hold none) */
	hasState: boolean;
}

// ── State readings: ranking, shapes, seeding (graph-bench-large-state#D1–#D3) ──

/**
 * A changed channel's tier (graph-bench-large-state#D1): `read` in the output schema or read by a node whose task in
 * that run made a model call; `input` in the input schema; `other` the rest, folded.
 */
export type ChangeTier = "read" | "input" | "other";

/** One row of a keyed table: an item matched by its key, or by value when it has none (`key` null). */
export interface KeyedRow {
	/** `[id=r1]`; null for an item matched by value */
	key: string | null;
	how: "added" | "removed" | "changed";
	old: unknown;
	new: unknown;
}

/** One run of a sentence-level text diff: kept, added or removed sentences joined. */
export interface TextSegment {
	how: "same" | "added" | "removed";
	text: string;
}

/** A change's shape, from its values (graph-bench-large-state#D2). */
export type DiffShape =
	| { shape: "appended"; items: unknown[] }
	| { shape: "keyed"; keyedBy: string | null; rows: KeyedRow[] }
	| { shape: "text"; segments: TextSegment[] }
	| {
			shape: "keys";
			keys: { key: string; how: KeyedRow["how"]; old: unknown; new: unknown }[];
	  }
	| { shape: "scalar"; old: unknown; new: unknown };

/** A channel a run changed, ranked (graph-bench-large-state#D1) and shaped (#D2). */
export interface RankedChange extends RunChannelChange {
	tier: ChangeTier;
	/** characters of JSON the change touched: the tier's order */
	size: number;
	shape: DiffShape;
}

/** A subgraph's changed channel, ranked the same way, kept under its parent node (graph-bench-large-state#D1). */
export interface RankedSubgraphChange extends SubgraphChannelChange {
	tier: ChangeTier;
	size: number;
	shape: DiffShape;
}

/** A thread's first run seeds it (graph-bench-large-state#D3): "started with N channels". */
export interface Seeding {
	channels: number;
}

/** One write of a channel on a thread: a channel's log (US3). */
export interface ChannelWrite {
	/** `<graph>/<run>/state@<n>[/ns:…]` */
	address: string;
	run: string;
	turn: number;
	step: number;
	writer: string | null;
	/** the thread's input step: the only write that seeds the thread (graph-bench-large-state#D3) */
	seed: boolean;
	change: ChannelChangeKind;
	/** counted, as `--state` counts it */
	summary: string;
	shape: DiffShape;
	/** the channel's value as this write left it */
	value: unknown;
}

/** One channel of a checkpoint's snapshot (US4). */
export interface SnapshotRow {
	channel: string;
	address: string;
	role: ChannelSchemaItem["role"] | null;
	/** the declared type; null when not declared */
	type: string | null;
	value: unknown;
	/** the last write at or before the checkpoint in its run; null for a value held from before the run */
	writer: string | null;
	step: number | null;
	/** changed at this checkpoint */
	changed: boolean;
}

export interface StateSnapshot {
	address: string;
	checkpointId: string;
	namespace: string;
	step: number;
	rows: SnapshotRow[];
}

/** Whether an answer's data is a state answer (graph-bench-state#D7): it is printed as its own flat envelope. */
export function isStateAnswer(data: unknown): data is StateAnswer {
	return (
		!!data &&
		typeof data === "object" &&
		"summary" in data &&
		"items" in data &&
		Array.isArray((data as { items: unknown }).items) &&
		"kind" in data
	);
}

// The Client reading of a run (one-design#D3, #D14): its input, custom stream events and output. `GET /api/runs/<graph>/<run>/client`.
/** What the run was given, as the records hold it. */
export interface ClientIn {
	kind: "input" | "resume";
	value: unknown;
}

/** The state write a `change` event points at: its channel and the step it was written at (one-design#D15). */
export interface ClientMatch {
	channel: string;
	step: number;
}

/** One custom stream event, or the consecutive `text` events of one node and step joined into one row. */
export interface ClientOut {
	/** 1-based position among the run's out rows: the address `show <run>/client/out/<n>`. */
	n: number;
	node: string;
	step: number;
	namespace: string;
	/** Seconds from the run's start to the row's first event; absent when it was replayed, not received live. */
	atSeconds?: number;
	/** `payload.kind` when the payload names one, else `custom`. */
	kind: string;
	summary: string;
	/** Only a joined `text` row: how many events it holds. */
	fragments?: number;
	/** Only a `step` row: how many identical consecutive events it folds (not set for one). */
	repeats?: number;
	/** The whole payload; a joined `text` row's is `{kind: "text", text}`. */
	payload: unknown;
	/** Only a `change` row: its matched state write; null when none (then `mismatch` is set). */
	match: ClientMatch | null;
	mismatch?: "no state write";
	/** Only a mismatch: the first name the matcher looked for (the payload's `channel`, else the change's inner `kind`, else its first key); absent when the payload names none. */
	looked?: string;
}

export interface ClientReading {
	in: ClientIn[];
	out: ClientOut[];
	/** The run's final values on the output schema's channels (all of them when the schema is unknown). */
	output: Record<string, unknown> | null;
}

export * from "./amounts";
export * from "./client-events";
export * from "./comparisons";

import type { ExperimentSetup, Grader } from "./comparisons";
import type { RoundFigures } from "./ideas";

export * from "./ideas";
