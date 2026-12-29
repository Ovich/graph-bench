/** The records' schema version; a database written by a newer one is refused (see-graph#D10); an older one is upgraded in place by the writer (calls#D10, call-labs#D13, experiments#D13, graph-bench-state#D16, capture-hook#D24, recording#D6); 8 clears what was recorded before blocks (recording-storage#1241); 9 drops the old experiments' tables (node-replay#D11); 10 every experiment made before it; 11 the store capture's entries, store calls, snapshots and items, and drops every experiment again (store-capture §3a); 12 every experiment and draft made before it, their numbers going on (runs-cases-waves#D12); 13 adds the graphs' definitions, keys the cases by their graph and gives each experiment its list of them, dropping nothing. */
export const RECORDS_SCHEMA_VERSION = 13;
/** The oldest schema a reader takes as it is: 13 only adds to it. */
export const RECORDS_READ_FROM_SCHEMA = 12;
/** How long a read-only reader waits on the writer's lock. */
export const RECORDS_BUSY_TIMEOUT_MS = 2_000;

/** Where the project's spending cap is kept, in `meta`; `cost/` reads and sets it. */
export const SPENDING_CAP_KEY = "spending_cap";
/** Beside it: the dollars spent on experiments an upgrade dropped, which still count. */
export const SPENT_ON_DROPPED_KEY = "spent_on_dropped";
/** The last upgrade that dropped the experiments made before it: when, formats, how many, the copy (ExperimentsDropped). */
export const EXPERIMENTS_DROPPED_KEY = "experiments_dropped";
/** And those paid with nothing kept: replays that failed. */
export const SPENT_UNKEPT_KEY = "spent_unkept";
/** When `purge --all` last counted the budget's spend from nothing again. */
export const SPEND_RESET_KEY = "spend_reset";
/** What the last line of an experiment left in `meta`: `experiment/` writes and reads it, an upgrade that drops the experiments clears it. */
export const LINE_MARKS = {
	/** What last stopped a line (T50). */
	halt: "experiment_halt",
	/** What stopped each version's replays, until a later line of it goes through. */
	versionStops: "version_stops",
	/** The line under way, as typed, until it ends: a bench that ended under it finds it cut off (J-1). */
	underWay: "line_under_way",
	/** The comparisons it asked the judges of: files of versions left behind are handed to nobody. */
	judgedFor: "judged_for_line",
	/** When each judge file was handed out. */
	handedOut: "judge_files_handed_out",
	/** When a judging agent last asked for files (`gbench judge`), epoch ms: every checkout's lines read it. */
	judgeAsked: "judge_asked_at",
	/** When `gbench judge` last told its agent to stop (nothing left, or a stop), epoch ms: one that asked since is still in its loop. */
	judgeEnded: "judge_ended_at",
	/** What was told of the fields every case lacks: said once for a set of cases. */
	emptyFields: "empty_fields_told",
} as const;
