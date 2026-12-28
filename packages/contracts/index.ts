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
	| "purge"
	| "record"
	| "find"
	| "start"
	| "case"
	| "try"
	| "finish"
	| "judge"
	| "budget";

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
	"purge",
	"record",
	"find",
	"start",
	"case",
	"try",
	"finish",
	"judge",
	"budget",
];

export interface VerbRequest {
	verb: VerbName;
	/** The positionals after the verb. */
	args: string[];
	/** The flags as `lib/` parsed them, without their dashes. */
	flags: Record<string, string | boolean>;
	/** The project's folder, as the CLI opened it from the caller's. */
	folder: string;
	/** The folder the command was typed in: every path a printed line names is relative to it (T47). */
	callerFolder?: string;
	/** `--input-file`, `--input -`: read by the CLI, unparsed. */
	inputText?: string;
	/** `--value-file`, `--value -`: read by the CLI, unparsed. */
	valueText?: string;
	/** run-node#1247: `--state-file`, read by the CLI, unparsed. */
	stateText?: string;
	/** run-config#1254: `--config-file`, read by the CLI, unparsed: the run's `configurable`. */
	configText?: string;
	/** CLI decision 10: `run --seed <file>`, read by the CLI, unparsed; a `--seed <run>` stays in the flag. */
	seedText?: string;
	/** grades#1252: the `--input-file` path as typed, for a run's default case. */
	inputFile?: string;
	/** `lab --from-request` of several files or a folder, read by the CLI. */
	files?: { path: string; text: string }[];
	/** key-per-send#1251: `resend`'s key and base URL from the calling shell, used for that act only. */
	send?: SendKey;
	/** `start`'s file or `try`'s worktree as typed: what a `next:` line repeats. */
	typed?: string;
	/** The calling agent's own configuration folder, when it is Claude Code: `start` reads there what it may do unasked. */
	agentConfig?: string;
	/** The bench as that agent runs it, when not as `gbench`: what a permission rule must name. */
	agentCommand?: string;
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
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** PD42's envelope, plus the text the CLI prints and its exit code. */
/** `gbench purge --older-than <dur>`'s data (index slice #1242 §5): what went, the home's size before and after, and the files left, with why. */
export interface PurgeOlderData {
	olderThan: string;
	runs: number;
	labs: number;
	/** Captured calls as old and of no run kept: a graph that isn't in langgraph.json leaves them. */
	callsOfNoRun: number;
	/** Runs as old that stay: each fills a case, is called by a run that stays, or calls one. */
	kept: number;
	bytesBefore: number;
	bytesAfter: number;
	notRemoved: { name: string; why: string }[];
}

/** One project home on this machine, as the index lists it (index slice #1242 §6): `gbench projects --json`. */
export interface ProjectEntry {
	/** The instance record's file name (`instances/<key>.json`) or the home dir's name; never re-hashed. */
	key: string;
	/** Its repository's, as its own page says it, else its folder's; the key with no instance record. */
	name: string;
	/** Beside another of the same name: its folder inside the repository, or its whole folder. */
	within?: string;
	/** From the instance record; null when there is none. */
	folder: string | null;
	/** The repository it is a checkout or a folder of (its main checkout), the index's one row; its own folder outside one;
	 * null when there is no instance record. */
	repository: string | null;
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
	/** T59a: the same bytes by what grows them; absent with no home. */
	split?: ProjectSizeSplit;
	/** T63: what of the home goes on its own, and when; absent with no home. */
	goes?: ProjectGoes;
	/** app-project#1261: `server` with a langgraph.json in the folder or above it, `app` without; null when the folder is gone. */
	kind: "server" | "app" | null;
}

/** T59a: a project home's bytes by what grows them, measured file by file; the parts sum to its size. */
export interface ProjectSizeSplit {
	/** The records' database (`records.sqlite` and its WAL). */
	records: number;
	/** The capture folder: the hook's files. */
	captures: number;
	/** The versions' worktrees, their installs and logs. */
	versions: number;
	/** What an upgrade or a gather copied. */
	copies: number;
	/** The rest: labs, the replays' seeds, the instance's log. */
	other: number;
}

/** T63: how long the bench keeps the copies it makes of a project's records before changing them, from each one's making. */
export const COPIES_KEPT_DAYS = { gather: 30, upgrade: 90 } as const;
export type CopyKind = keyof typeof COPIES_KEPT_DAYS;

/** T63: what of a project home goes on its own at a bench's start, and when, so nobody wonders whether cleanup runs. */
export interface ProjectGoes {
	/** The worktrees the bench made under `versions`. */
	worktrees: number;
	/** Of those, the ones no unfinished experiment needs: each goes once unused for `unusedDays`. */
	unneeded: number;
	unusedDays: number;
	/** When the first of those goes, ISO; null with none. */
	firstAt: string | null;
	/** When the last copy of each kind goes, ISO; a kind with none absent. */
	copiesUntil: Partial<Record<CopyKind, string>>;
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

/** A stopped project the index opens: what its page shows at once, written into it by the hub. */
export interface OpeningProject {
	key: string;
	/** As the index names it: its repository's, else its folder's. */
	name: string;
	folder: string;
	/** When the hub started its bench. */
	since: string;
	/** How long its start may take before the page says the index stopped answering. */
	limitMs: number;
}

/** `GET /api/open/:key`: how the start of a project's bench goes, read from that start alone; `POST` begins it (T98). */
export type OpenState =
	| { starting: true; since: string }
	| { url: string }
	| { failed: string; next?: string }
	| { notFound: string };

export interface VerbAnswer {
	kind: string;
	address: string;
	data: unknown;
	truncated: boolean;
	next: string[];
	/** The output lines, rendered by the instance; Activity stores the first, unless `said` is given. */
	text: string;
	/** What the person's Activity says of it, in what the page shows (versions, cases, results), when its first line is the
	 * agent's own instructions (a prompt, a list of files). */
	said?: string;
	exit: ExitCode;
	/** What it speaks of on the person's page: an address they can open, its place after the `#`. */
	page?: string;
	/** Set by a verb whose answer changed something, an act on the page (a lab written, a send made), whatever its tries answered; never on a refusal or a dry run (see-graph#D28, call-labs D35 (5)). */
	acted?: true;
	/** No Activity row for it: an answer that tells the person nothing (a judging agent ending where nothing was judged, D2-11). */
	unsaid?: true;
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
	/** The latest fault the instance kept and lived through (a rejected job, a write the disk refused); absent for none. */
	fault?: string;
}

/** key-per-send#1251: the key and base URL a `resend` carries from the calling shell, for that act only; never stored. */
export interface SendKey {
	apiKey?: string;
	baseUrl?: string;
}

/** key-per-send#1251: whether the shell running a verb has `GBENCH_ANTHROPIC_API_KEY` (the brief's and doctor's `--json`). */
export type LabSendsWord = "set" | "not set";

// ---------- the read API (the page's, behind the page session; see-graph#D25) ----------

/** An attached server as bare `gbench` says it (T126): its state, its capture while served, what it does not serve now. */
export interface ServerStatusWords {
	state: string;
	capture?: string;
	/** An up server's graphs it no longer lists: `not served now: a, b (<url>)`. */
	notServed?: string;
	/** IS-3: a server not up, what it served when last seen: `last seen serving 5 graphs (22:35)`, an older day with its date (D4-8). */
	lastSeen?: string;
	/** ISO: its last answer, a server not up; absent where this bench had none. */
	lastSeenAt?: string;
}

/**
 * The CLI's own status (T126): the lines bare `gbench` and doctor print, from the one function that prints them. The
 * page shows these strings as they are and never words a status of its own.
 */
export interface CliStatus {
	/** The recording line: whose runs are kept, and `(no hooked app running)`. */
	recording: string;
	/** `store capture: on`, or off and why. */
	storeCapture: string;
	/** By attached server URL. */
	servers: Record<string, ServerStatusWords>;
	/** An app project (no langgraph.json): `app project: …`. */
	appProject?: string;
}

/** What the instance serves at `GET /api/state` and the page's frame reads (grounding#D30, #D20). */
export interface InstanceState {
	/** The project folder the instance was started in. */
	project: { folder: string; name: string };
	/** graph-bench-connect#D15, #D24: the project's `langgraph.json` and how to serve it; null when none was found. */
	langgraphConfig: LanggraphConfigState | null;
	/** The Agent Servers attached, each with its graphs. */
	servers: AgentServerState[];
	/** The graphs with recorded runs that none of those servers gives. */
	notAttached: GraphState[];
	instance: {
		port: number;
		startedAt: string;
		version: string;
		/** A dev build's sha (`GBENCH_BUILD`); with the version, the build whose page it serves (T41). */
		build?: string;
	};
	/** The bench's home, when it is not the person's own `~/.graph-bench`. */
	home?: string;
	/** The CLI's own status lines (T126): the page's one source for what bare `gbench` also says. */
	status?: CliStatus;
	/** This home's own index while it runs (T121); absent with none, under `GBENCH_NO_HUB`: the page links to no other. */
	hub?: string;
	/** The newest runs, newest first: the selector's fields only, read from stored rows, nothing computed per run (recording#D7). */
	runs: RunListing[];
	/** The newest Activity rows, oldest first. */
	activity: ActivityRow[];
	/** The project's recording switch, for all its checkouts (recording#D1, T15b): on with the recording open, or off. */
	recording: RecordingSwitch;
	/** The project's spending cap and its spend (node-replay#D17); absent while none is set. */
	spending?: ProjectSpending;
	/** How many experiments the project holds, those drafted and not started with them (the list's lines): the rail's count; and the last upgrade that dropped older ones, said where
	 * one of them was open. */
	experiments?: { count: number; dropped?: ExperimentsDropped };
	/** T56, T59a, T151b: what the bench did on its own (the checkouts it gathered, the disk it freed), said in the last day: every
	 * poll's, never taking the CLI's line; the page closes it for itself. */
	gathered?: SaidOnceNotice[];
}

/** A line the bench said once, and when (T151b). */
export interface SaidOnceNotice {
	at: string;
	text: string;
}

/** An upgrade of the records that dropped the experiments made before it (store-capture §3a): when, from which format to
 * which, how many, and the copy of the records as they were. */
export interface ExperimentsDropped {
	at: string;
	fromSchema: number;
	toSchema: number;
	count: number;
	copy?: string;
}

/** The project's spending cap and what was spent against it since one was first set (node-replay#D17). */
export interface ProjectSpending {
	cap: {
		dollars: number;
		/** The person's words that set it. */
		ok: string;
		at: string;
		/** When a cap was first set: what is spent counts from here. */
		since: string;
	};
	spent: {
		total: number;
		experiments: number;
		labs: number;
		/** Runs `gbench run` started. */
		recordings: number;
	};
	/** What experiments' replays had cost before a cap was first set: in their own cost, in no count of the cap; absent at $0. */
	before?: number;
	/** The cap less what is spent; 0 at most. */
	left: number;
	/** When `gbench purge --all` last counted the spend from nothing again, after the cap's `since`; absent while none did. */
	countedFrom?: string;
}

/** What the project's bench keeps while it runs: every run (`on`, always), and its capture hooks' errors. */
export interface RecordingSwitch {
	on: boolean;
	/** Since when this bench keeps them. */
	id?: number;
	since?: string;
	/** T101: the capture hooks' errors since the bench before this one stopped: how many, the first and the last
	 * one's words, each `<where in the hook> in <graph>: <error>` (L-d). */
	hookErrors?: { count: number; first: string; last: string };
	/** The errors an older hook wrote (before an upgrade, the build loaded now `before`): folded, never counted as now's. */
	hookErrorsEarlier?: { count: number; last: string; before: string };
}

/** Where a run's code was, when the project's runs come from several checkouts. */
export interface RunCode {
	/** `fixes@1a2b3c4`, `+` after a commit with changes of its own; the part that is known. */
	at: string;
	checkout: string;
}

/** What a verb's request is answered with, a line at a time, when its caller asks for `VERB_LINES`. */
export type VerbLine = { say: string } | { answer: VerbAnswer };
export const VERB_LINES = "application/x-ndjson";

export interface RunListing {
	code?: RunCode;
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
	nestedIn?: NestedIn;
}

/** A served graph's run nested in another's node (T16, T127): the run it is nested in, and who started the outermost
 * one, the origin it takes, as the CLI's show says (`started by graph-bench, nested in intake/r1`). */
export interface NestedIn {
	graphId: string;
	name: string;
	startedBy: string;
	byBench: boolean;
	/** L-6: the outer run's first call made in this run, `<graph>/<run>/<0001>`; in a run's detail only, absent with none. */
	call?: string;
}

/** L-13: the run a nested run sits in, as the CLI's `show` and its `--json` name it (`in application/r249`). */
export interface RunParent {
	graph: string;
	run: string;
	/** The parent's first call made in the nested run, `<graph>/<run>/<0001>`: said by `show <run>`, absent with none. */
	call?: string;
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
	/** V9-2: it answers, but not as an Agent Server (no LangGraph version in /info). */
	| "not-agent-server"
	| "needs-credentials";

/**
 * A graph's state: its server's reachability; `gone` when its server no longer serves it, kept with its history
 * (see-graph#D12); `not-attached` when no attached server is its own, its recorded runs all there is.
 */
export type GraphServingState = ReachabilityState | "gone" | "not-attached";

/**
 * The capture hook's state in one server (capture-hook#D29), the words `doctor` prints: `active`, `loaded` (no model call
 * yet), `bypass`, `off`; V3-2c: `not-loaded` (capture set, and the server's process left no load mark of a build that
 * marks them at load), `cant-tell` (its reason says why).
 */
export type ServerCaptureState =
	| "active"
	| "loaded"
	| "bypass"
	| "off"
	| "not-loaded"
	| "cant-tell";

/** V3-2c, V3-9: a server whose process runs another build's hook than the bench's: said with its restart, never "on" alone. */
export const OLDER_HOOK_WORDS = "a hook from an older build";

/** SH3-13: a hook loaded in a server with no graph call in its process: true whatever runs were recorded before it. */
export const NO_CALL_SINCE_START = "no graph call since it started";

/**
 * A server's capture state in the words bare `gbench`, `doctor` and the page all say (SH3-13: one source); `reason` the
 * bypass the hook reported.
 */
export function captureWordsOf(
	capture: ServerCaptureState,
	reason?: string | null,
): string {
	switch (capture) {
		case "active":
			return reason ? `capture active; bypass: ${reason}` : "capture active";
		case "loaded":
			return `capture on · ${NO_CALL_SINCE_START}`;
		case "bypass":
			return `capture bypass: ${reason ?? "reason unknown"}`;
		case "off":
			return "capture off";
		case "not-loaded":
			return "capture set, but this server never loaded the hook: restart it with the hook's variables set";
		case "cant-tell":
			return `capture can't tell: ${reason ?? "reason unknown"}`;
	}
}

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
	/** The bypass the hook reported, with `capture` `bypass` or `active` beside a bypass; why, with `cant-tell`; null otherwise. */
	captureReason?: string | null;
	/** When this server was first attached (ISO); absent for rows from before 0.1.9 (field-019#D7). */
	attachedAt?: string;
	/** How it was attached: the URL given to gbench, the start probe, or `gbench attach` (field-019#D7). */
	attachedBy?: "argument" | "probe" | "attach";
	/** Whose it is, while several checkouts use the bench: the branch, or the short commit when detached. */
	checkout?: { name: string; folder: string };
	/** Of the app's own entry, `up` as long as it has runs: whether a hooked process of its checkout runs now. */
	isAppRunning?: boolean;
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
	/** Its last finished run failed (error or timeout; F17): its red dot, gone at the next success. */
	lastRunFailed?: true;
	/** How many runs the records hold for it, the sidebar's `3r` (calls#D22). */
	runCount?: number;
	/** L-7: how many of them the app's invocations made: the menu lists the graph under the app while no server serves it. */
	appRunCount?: number;
	/** How many of them are nested in another graph's run, by that graph (`{ application: 12 }`); absent with none. */
	nestedRunCounts?: Record<string, number>;
	/** When its newest run began (ISO); absent with no run. */
	lastRunAt?: string;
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
	code?: RunCode;
	nestedIn?: NestedIn;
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
	/** Absent while it runs, and where nothing told when it ended. */
	endedAt?: string;
	/** Several ran side by side and only their step was timed: its start and end, not this task's own. */
	isStepTime?: true;
	error?: string;
}

export interface RunCheckpoint {
	namespace: string;
	checkpointId: string;
	parentId?: string;
	step: number;
	/** Absent where the bench only heard of it after, and nothing else tells. */
	createdAt?: string;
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
	mark?: ActivityMark | null;
	/** A verb row's command as the agent ran it (`gbench run review_js --input '@example'`); `text` is then its result (v4-F16). */
	command?: string;
	/** An event the verb row that follows already says (an attach's per-graph rows): Activity reads them as that verb's one line (experience-fixes#D16, v2-F2). */
	saidByVerb?: true;
	text: string;
}

/** A mark an Activity row sets on its graph, the strongest first (see-graph#D4). */
export type ActivityMark = "interrupted" | "running" | "new";

/** A graph's mark in the sidebar, `failed` read from its runs (`lastRunFailed`), never from Activity (F17); `graphMarkOf` says which shows. */
export type GraphMark = "failed" | ActivityMark;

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
	/** A model call's own label, its first (run name, metadata.label or tag), when the code gave one (NEW-21). */
	label?: string;
	/** L-6: `<graph>/<run>` of the served graph's run nested in this one that made the call; absent for the run's own. */
	nestedRun?: string;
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
	/** `tool`, one tool of the request (`tools[0]`, its text its JSON); `answer format`, `output_config.format`. */
	role: "system" | "user" | "assistant" | "tool" | "answer format";
	type: "text" | "thinking" | "tool_use" | "tool_result" | "json";
	chars: number;
	/** The part's `cache_control`, when it carries one. */
	cacheMarker?: CacheMarker;
	/** The tool's name: of a tool, of a `tool_use` and of its `tool_result`. */
	toolName?: string;
	text: string;
}

/** A block's `cache_control`, shown only. */
export interface CacheMarker {
	ttl: "5m" | "1h";
	/** The request's own top-level `cache_control`: it marks the last message block, one with no marker of its own. */
	isAutomatic?: true;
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

/** The step a call was made in: its node's path; a call of a run called by this one, under that run's graph. */
export const stepPathOf = (
	row: Pick<CallRow, "path" | "node" | "nestedRun">,
): string[] => [
	...(row.nestedRun
		? [row.nestedRun.slice(0, row.nestedRun.lastIndexOf("/"))]
		: []),
	...(row.path.length > 0 ? row.path : [row.node]),
];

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
	/** `calls` whole, `<graph>/<run>/<0001>`: a group may span runs. */
	addresses: string[];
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
	/** With "an earlier block changed": the first that differs from the node's previous call, `messages[0].content[0]`, or what is no block: `tools`, `output_config.format`, `tool_choice`, `thinking`, `output_config.effort`. */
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
	/** Tokens it wrote, or sent uncached, that an earlier call had already put in the cache, the same content; absent with none. */
	missed?: number;
	/** `missed` is split by characters, not counted. */
	missedIsEstimate?: true;
	/** Tokens it wrote that an earlier call's cache had held until it expired, within the hour before: in no `missed`. */
	expired?: number;
	/** `expired` is split by characters, not counted. */
	expiredIsEstimate?: true;
	/** The earlier call its cause is told against, `<graph>/<run>/<0001>`; of a parallel write, the first. */
	missedFrom?: string;
	/** What reading them instead would have saved, in dollars; null when not priced. */
	missedCost?: number | null;
}

/** Tokens that had expired within the hour: a 1 h cache would have read them. */
export interface ExpiredCache {
	tokens: number;
	/** Split by characters, not counted. */
	isEstimate?: true;
	/** What a 1 h cache would have saved, the dearer write of those beginnings deducted; zero or less, it would have cost more; null when not priced. */
	saved: number | null;
}

/** What is no block but voids what was cached as one does, and what of it. */
const CHANGED_SETTINGS: Record<string, { words: string; voids: string }> = {
	tools: { words: "other tools", voids: "nothing cached" },
	"output_config.format": {
		words: "another output format",
		voids: "nothing cached",
	},
	tool_choice: { words: "another tool choice", voids: "no cached message" },
	thinking: { words: "other thinking settings", voids: "no cached message" },
	"output_config.effort": {
		words: "another effort",
		voids: "no cached message",
	},
};

/** A call's cause as the CLI and the page both say it: `an earlier block changed: system[1]`; null with none. */
export function causeWordsOf(
	call: Pick<CacheCall, "cause" | "changedBlock" | "read" | "input">,
): string | null {
	if (!call.cause) return null;
	if (!call.changedBlock) return call.cause;
	const setting = CHANGED_SETTINGS[call.changedBlock];
	if (!setting) return `${call.cause}: ${call.changedBlock}`;
	const share = call.input
		? Math.round((100 * (call.read ?? 0)) / call.input)
		: 0;
	// what was read all the same was cached by a call before that one
	const rest = call.read
		? `only ${share || "under 1"}% was read`
		: `${setting.voids} could be read`;
	return `${setting.words} than the earlier call: ${rest}`;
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
	/** Of its calls together; absent with none. */
	expired?: ExpiredCache;
	doubleWrites: DoubleWrite[];
	rulesBroken: RuleBroken[];
}

/** What a tool says of a run with no model call, by where its calls come from (calls#D18, V4-6); Calls, Cost and Cache alike
 * (V4-3, D7); "yet" only while the run goes on (V3-11). */
export function noCallWordsOf(run: {
	callsFrom: CallsFrom;
	status: RunStatus;
}): string {
	const { callsFrom } = run;
	switch (callsFrom) {
		case "stream":
			return run.status === "pending" || run.status === "running"
				? "no model call in this run yet"
				: "no model call in this run";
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

/** A lab's `match:` line, as `show lab:` and the lab page say it (V5-m7): its latest verdict, or why it has none. */
export function labMatchLineOf(lab: {
	match?: MatchVerdict;
	variantCount: number;
}): string {
	if (lab.match) return `match: ${matchWordsOf(lab.match)}`;
	return lab.variantCount
		? "match: none, its answers are compared with no recorded one"
		: "match: not sent yet";
}

/** A lab as `CallDetail.labs` lists it (call-labs#D27). */
export interface CallLab {
	name: string;
	/** Absent before its first send. */
	match?: MatchVerdict;
}

/** What a lab was opened from (call-labs#D14, #D24): a call, a variant, or nothing (`--new`). */
export type LabSource = (
	| {
			from: "call";
			address: string;
			graphId: string;
			node: string;
			n: number;
			/** The call's own label when it had one (NEW-21). */
			label?: string;
	  }
	| { from: "variant"; variant: string }
	| { from: "new" }
	// from-request#1255: a Messages body captured elsewhere, its file's basename
	| { from: "request"; file: string }
	// call-lab#D1: a call of an experiment's replay, `exp:<n>/<version>/<case>/<replay>/<call>`
	| { from: "replay"; address: string; node: string; label?: string }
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
	/** Billed but not answered: its cost is the estimate it was sent with (V4-4). */
	estimated?: true;
	error?: string;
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

/** One row of `GET /api/labs`, newest first. A lab that is beside another is not a row of its own. */
export interface LabRow {
	name: string;
	/** Its calls' node names, distinct. */
	calls: string[];
	/** The first call's address. */
	from: string;
	/** The samples sent, of either lab of the pair. */
	runs: number;
	/** Dollars spent by every send of either lab. */
	spent: number;
	/** Its last sample's time (ISO), else when it was made. */
	lastUsed: string;
}

/** `GET /api/labs`. */
export interface LabList {
	labs: LabRow[];
}

/** `GET /api/labs/:name`: what the page draws of a lab, one column or two. */
export interface LabPage {
	name: string;
	columns: LabColumn[];
}

/** What a Run and a copy are asked for: the call as recorded, or the files as they stand. */
export type LabColumnOf = "recorded" | "files";

export interface LabColumn {
	lab: string;
	of: LabColumnOf;
	node: string;
	/** The call's, or `v:<name>` of an edit. */
	address: string;
	isEdited: boolean;
	/** The page address of the call in Runs, or of the replay; absent when there is none. */
	href?: string;
	/** The request is not exact: why, in the page's words. */
	note?: string;
	/** The body as it would be sent, for raw. */
	request: unknown;
	/** What the model does not read. */
	parameters: Record<string, unknown>;
	/** Everything the model reads: the tools, the system prompt, the answer format, the messages. */
	blocks: Block[];
	answers: LabAnswer[];
	/** What one sample costs: the mean of this column's priced answers; absent when none is priced. */
	costEach?: number;
	/** Why Run cannot go now, in the page's words; absent when it can. */
	stop?: string;
}

/** A part of an answer, as the page draws it. */
export type LabAnswerPart =
	| { type: "text" | "thinking"; text: string }
	| { type: "tool_use"; name: string; input: unknown };

export interface LabAnswer {
	/** `recorded in the replay`, `recorded in the run`, `run 3`. */
	name: string;
	status: TryStatus;
	parts: LabAnswerPart[];
	tookMs?: number;
	cost?: number;
	tokensOut?: number;
	error?: string;
}

/** `POST /api/labs/:name/run`: `n` samples, 1 to 50, of that column's context alone. */
export interface LabRunAsk {
	of: LabColumnOf;
	n: number;
}

/** What the POST answers: under way, or why not, in the words `LabColumn.stop` uses. */
export type LabRunAnswer = { started: number } | { stop: string };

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

/**
 * What a run's header and picker say of its state: never a value, whatever the state holds. The same readings as
 * `RunStateView`: its thread's runs, each with its `changes`' channels, and how many `mismatches`.
 */
export interface RunStateHead {
	runs: { run: string; changed: string[] }[];
	mismatches: number;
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
export * from "./calibration";
export * from "./client-events";
export * from "./comparison";
export * from "./comparison-detail";
export * from "./decision";
export * from "./experiment";
export * from "./experiment-file";
export * from "./experiments-overview";
export * from "./id-said";
export * from "./path-changes";
export * from "./range";
export * from "./range-nothing";
export * from "./replay-run";
export * from "./rubric";
export * from "./store";
