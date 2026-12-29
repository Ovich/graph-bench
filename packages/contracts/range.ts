// The Runs page's read: every run of a time range in one answer per view, `GET /api/range/<view>`, and `gbench show
// @today`. A row is what today's per-run route gives, made by the same functions, its long values cut (`light`): the
// opened pane reads the whole thing through the per-run route.
import type {
	CacheCall,
	CacheRun,
	CallRow,
	CallsFrom,
	ChannelSchemaItem,
	ClientReading,
	DollarsByKind,
	ExpiredCache,
	MismatchItem,
	NodeCost,
	RankedChange,
	RunCode,
	RunCost,
	RunStatus,
	SnapshotRow,
	StateViewChange,
	StateViewRun,
	StateViewStep,
} from "./index";
import type { RangeNothing } from "./range-nothing";
import type { StoreKind, StoreOp, StoreOpName, StoreView } from "./store";

export const RANGE_VIEWS = [
	"runs",
	"client",
	"state",
	"calls",
	"cost",
	"cache",
	"store",
	"graph",
] as const;
export type RangeView = (typeof RANGE_VIEWS)[number];

export const isRangeView = (name: string): name is RangeView =>
	(RANGE_VIEWS as readonly string[]).includes(name);

/**
 * What a range is asked with, as the query of `GET /api/range/<view>`. `from` and `to` are ISO instants, `from` in the
 * range and `to` not; no `from` is from the first run, no `to` is up to now and on.
 */
export interface RangeQuery {
	from?: string;
	to?: string;
	/** The range begins with the oldest run still under way at `from`, no more than an hour before it. */
	underWay?: boolean;
	/** Runs of these graphs, or holding a run of one; `graph=` once per graph. None: every graph. */
	graph?: string[];
	/** That thread's runs only. */
	thread?: string;
	/** A replay's name (`replayNameOf`): it alone, as a run, whatever else is asked. */
	replay?: string;
	/** `RangeAnswer.earlier.before` of the last part: the part before it. */
	before?: string;
	/** `RangeAnswer.stamp` of the last answer: only the runs that moved since. */
	changed?: string;
}

/** One run called by another, at any depth: its rows are the outermost run's. */
export interface RangeNestedRun {
	graphId: string;
	name: string;
	status: RunStatus;
	startedAt: string;
	endedAt?: string;
}

/** An outermost run: what its divider says. */
export interface RangeRun {
	/** `<graph>/<run>`: its key in `RangeAnswer.rows`. */
	address: string;
	/** The branch and commit it ran, when the project's runs come from several checkouts. */
	code?: RunCode;
	graphId: string;
	name: string;
	threadId: string;
	/** As it stands (`shownStatusOf`): `interrupted` while its thread waits on its question. */
	status: RunStatus;
	startedAt: string;
	endedAt?: string;
	startedBy: string;
	byBench: boolean;
	label?: string;
	/** Its first line; the API's own words when a call explains the failure, as the run's own answer says them. */
	error?: string;
	/** The question it waits on, its payload cut. */
	interrupt?: unknown;
	/** Its model calls, with those of what it called. */
	calls: number;
	/** Where they are read from: with none, whether it made none or none was kept (`noCallWordsOf`). */
	callsFrom: CallsFrom;
	/** Dollars, with what it called; 0 when it made no call, null when none is priced or none was kept. */
	cost: number | null;
	/** How many of `calls` have no price: `cost` leaves them out. */
	notPriced: number;
	/** Every run it called, at any depth, oldest first. */
	nested: RangeNestedRun[];
	recorded: { input: boolean; output: boolean; steps: boolean };
	/** Moves when anything of it moved. */
	stamp: string;
}

/** A graph that ran in the range, whatever `graph` asks: a line of the graphs filter. Most runs first. */
export interface RangeGraph {
	graphId: string;
	/** Outermost runs that are of it or called one: what `graph=` it answers. */
	runs: number;
	/** Of those, the ones of another graph. */
	nested: number;
}

/** Of the whole range as asked, never of the part sent. */
export interface RangeTotals {
	/** Outermost runs. */
	runs: number;
	/** Of those, ended in error or timeout. */
	failed: number;
	/** Of those, waiting on a person. */
	waiting: number;
	running: number;
	/** Model calls. */
	calls: number;
	/** Runs with no call kept, whatever they made; those still going whose calls are read when they end included. */
	withoutCalls: number;
	/** Runs the view could not see (a code of `nothing` other than `none`): what they did is in none of its figures. */
	unseen: number;
	/** Dollars of what is known; 0 when no run made a call, null when no call's is known. */
	cost: number | null;
	notPriced: number;
	/** The view's rows as the page lists them: `41 of 1,474`. */
	rows: number;
}

/** `GET /api/range/<view>`. */
export interface RangeAnswer<Row, Totals extends RangeTotals = RangeTotals> {
	/** As asked; the first run's start, or this answer's time, where none was. */
	from: string;
	to: string;
	/** Outermost only, oldest first. */
	runs: RangeRun[];
	/** By `RangeRun.address`, in run order; none for a run with nothing for this view. */
	rows: Record<string, Row[]>;
	/** By address: why the view has nothing of a run, or not what it counts, as a code; its words: `nothingWordsOf`. */
	nothing: Record<string, RangeNothing>;
	totals: Totals;
	graphs: RangeGraph[];
	/** More, before the first run sent; `before` goes back as it is. */
	earlier?: { runs: number; before: string };
	/** With no run in the range: the newest local day that has some, `from` its midnight, `to` the next, `at` when its
	 * newest run began. */
	newest?: { from: string; to: string; at: string; runs: number };
	/** Goes back as `changed`. */
	stamp: string;
	/** Only the runs that moved since `changed`: joined to those held. Absent: the answer is whole, and replaces them. */
	since?: string;
	/** With `since`: the addresses that were in the range and are no more. */
	gone?: string[];
}

/** What the runs' calls come to together, tools with them; a called run's are its outermost run's. */
export interface RangeCallsTotals extends RangeTotals {
	/** The model calls of each step, by the outermost run's graph (`stepPathOf`), in the order each first comes. */
	steps: { graphId: string; path: string[]; calls: number }[];
	/** Tool calls. */
	tools: number;
	/** Model and tool calls that failed. */
	failedCalls: number;
	/** Model calls that ended as they should not (`stopAbnormal`), and by what. */
	cut: { calls: number; reasons: string[] };
	/** Under way now. */
	live: number;
	/** The model call that took longest; `address` is its outermost run's and its number: what opens it in the list. */
	longest: { address: string; node: string; tookMs: number } | null;
	/** Every model called, in the order each first comes. */
	models: string[];
	/** A folded row counts its events. */
	customEvents: number;
}

/** What the runs' clients received together, times on each outermost run's clock (`placedOutOf`). */
export interface RangeClientTotals extends RangeTotals {
	/** Custom events, a folded row counting its own. */
	events: number;
	/** The out rows of each kind, in the order each first comes. */
	kinds: { kind: string; rows: number }[];
	changes: number;
	/** Of those, with no state write. */
	mismatches: number;
	/** The latest first event of any run. */
	slowestFirst: { address: string; seconds: number } | null;
	/** Before the event `n` of its own run (`longestSilenceOf`). */
	longestSilence: { address: string; n: number; seconds: number } | null;
}

/** A run's Client reading: the outermost run's first, then each run it called, named. */
export interface RangeClient extends ClientReading {
	nestedRun?: string;
	/** What its events' `atSeconds` count from. */
	startedAt: string;
	endedAt?: string;
}

/**
 * A channel a run changed. Its `shape` holds no value but a single one's: the keys and items to count. With nothing in the
 * channel before, no `first`, and 0 `paths`.
 */
export interface RangeStateChange extends RankedChange {
	/** The first place that changed, both sides short; one absent where it was added or removed. */
	first?: { path: string; old?: unknown; new?: unknown };
	/** How many places changed (`pathChangesOf`; of a list with keys, by its items' keys). */
	paths: number;
}

/** A channel written: of a run its value before and after, of a subgraph's step the whole change, of a run's own step no more. */
export type RangeWrite = Pick<StateViewChange, "channel" | "writer"> &
	Partial<StateViewChange>;

/** A step as the lines mark it. */
export type RangeStep = Omit<StateViewStep, "changes"> & {
	changes: RangeWrite[];
};

/**
 * A run's channels as State lists them: the outermost run's first, then each run it called, named. A list's items and an
 * object's keys are all there to count, what they hold left out.
 */
export interface RangeState
	extends Omit<
		StateViewRun,
		"calls" | "costUsd" | "readShare" | "input" | "ranked" | "steps" | "changes"
	> {
	steps: RangeStep[];
	changes: RangeWrite[];
	ranked: RangeStateChange[];
	graphId: string;
	nestedRun?: string;
	/** False: no step was kept; `changes` and `ranked` are what it ended with against what it was given, `steps` none. */
	stepsRecorded: boolean;
	/** Why no step was kept, when the app's hook said it. */
	stepsOut?: string;
	/** False: what it gave back was not kept. `end` is then what it was given; what it changed is not known, and none is listed. */
	endRecorded: boolean;
	/** Every channel at the run's end; with no step kept, `step` null and the run's own address. */
	end: SnapshotRow[];
	/** Its last step against the declared schema. */
	mismatches: MismatchItem[];
}

export interface RangeStateTotals extends RangeTotals {
	/** The channels as declared, by graph; none for a graph whose schema was never read. */
	channels: Record<string, ChannelSchemaItem[]>;
	/** Values against the declared schema, over every run's end. */
	mismatches: number;
	/** The channels some run changed, each once by its graph (a subgraph's by it too), and every channel listed. */
	changed: number;
	declared: number;
	/** Runs with something of their state, and no step. */
	withoutSteps: number;
	/** Runs, of those, whose end was not kept: what they changed is not known. */
	withoutEnd: number;
}

/** One node over the range, by the graph whose node it is. */
export interface RangeNodeCost extends NodeCost {
	graphId: string;
}

/** What the range's calls cost together: `RunCost` over all of them. */
export interface RangeCostTotals
	extends RangeTotals,
		Omit<RunCost, "perNode" | "calls" | "cost" | "notPriced" | "fromState"> {
	/** Costliest first. */
	perNode: RangeNodeCost[];
}

/** A run's cache reading; a call's `blocks` are joined between its markers, whose places on the bar they keep. */
export interface RangeCache extends CacheRun {
	calls: RangeCacheCall[];
}

export interface RangeCacheCall extends CacheCall {
	/** `<graph>/<run>` of the run called that made it; absent for the run's own. */
	nestedRun?: string;
}

/** One node's cache over the range. */
export interface RangeCacheNode {
	graphId: string;
	path: string[];
	calls: number;
	/** Of its input, 0 to 1; null with no input. */
	share: number | null;
	read: number;
	written: number;
	plain: number;
	/** Its calls' `missed` together. */
	missed: number;
	/** One of them is split by characters, not counted. */
	missedIsEstimate?: true;
	/** Their `missedCost`; null when none is priced. */
	missedCost: number | null;
	cost: number | null;
}

export interface RangeCacheTotals
	extends RangeTotals,
		Pick<
			CacheRun,
			"share" | "read" | "written" | "plain" | "saved" | "onWrites"
		> {
	/** Of the range's calls together, a beginning's dearer write deducted once; absent with none. */
	expired?: ExpiredCache;
	/** The most dollars missed first. */
	perNode: RangeCacheNode[];
}

export interface RangeStoreOp extends StoreOp {
	at: string;
	/** Milliseconds from its outermost run's start. */
	atMs: number;
	/** `<graph>/<run>` of the run called that made it, whose step `step` is; absent for the run's own. */
	nestedRun?: string;
}

/** A run's store, with what it called: one per run. */
export interface RangeStore extends Omit<StoreView, "ops"> {
	ops: RangeStoreOp[];
}

/** What the runs did to the store together. */
export interface RangeStoreTotals extends RangeTotals {
	ops: Record<StoreOpName, number>;
	misses: number;
	/** Searches outside the seed that found items. */
	searchedOutside: number;
	/** What each operation did to its item (`opKindsOf`): every write is one of added, edited, removed and written. */
	kinds: Record<StoreKind, number>;
}

/** What the range's runs of one graph recorded of one node. */
export interface RangeGraphNode {
	/** As Graph names it, a subgraph's node after its own: `research:think`. */
	node: string;
	/** The graph's runs something of it was recorded in: a task, a call or a store operation. */
	runs: number;
	/** Of those, the ones with a task that failed there. */
	failed: number;
	calls: number;
	/** Its tasks' time together, or its calls' where no task was timed; null when neither has one. */
	ms: number | null;
	/** Of `runs`, the ones with no time of it known: in no `ms`. */
	untimed: number;
	cost: number | null;
	dollars?: DollarsByKind;
	storeOps: number;
	/** The state writes its tasks made. */
	writes: number;
}

/** A graph of the range, drawn with no run picked. */
export interface RangeGraphSum {
	graphId: string;
	/** Its runs in the range, the called ones included. */
	runs: number;
	/** Of those, the ones whose tasks were recorded: only there "did not run" is known. */
	withTasks: number;
	/** Called by another graph in every run. */
	calledOnly: boolean;
	nodes: RangeGraphNode[];
	/** When its definition changed within the range (ISO), oldest first. */
	definitionChanged: string[];
}

export interface RangeGraphTotals extends RangeTotals {
	/** The outermost before the called, the most used first. */
	sums: RangeGraphSum[];
}

/** Each view's row and totals. Client, State, Cache and Store read a run as one thing: a run's rows are that one. */
export interface RangeViews {
	runs: { row: never; totals: RangeTotals };
	client: { row: RangeClient; totals: RangeClientTotals };
	state: { row: RangeState; totals: RangeStateTotals };
	calls: { row: CallRow; totals: RangeCallsTotals };
	cost: { row: CallRow; totals: RangeCostTotals };
	cache: { row: RangeCache; totals: RangeCacheTotals };
	store: { row: RangeStore; totals: RangeStoreTotals };
	/** Its runs are `runs` and their `nested`; one picked is read through its own routes. */
	graph: { row: never; totals: RangeGraphTotals };
}

export type RangeAnswerOf<View extends RangeView> = RangeAnswer<
	RangeViews[View]["row"],
	RangeViews[View]["totals"]
>;

/**
 * `GET /api/graphs/:graphId/structure?xray=0|1[&at=<ISO>]`: the graph as LangGraph's `/assistants/{id}/graph` gives it,
 * and where it was read. `at`: the newest kept from before then, else the oldest.
 */
export interface GraphStructure {
	nodes: { id: string; type?: string; data?: unknown }[];
	edges: { source: string; target: string; conditional?: boolean }[];
	/** Its server, just now, or the records. */
	from: "server" | "records";
	/** When this definition was first seen; absent when it was not kept yet. */
	since?: string;
}
