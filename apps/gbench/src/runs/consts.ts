/** `run` waits this long before answering 3 (D20). */
export const RUN_WAIT_S = 90;
/** `wait --for`: default and most (D20, D40 (7)). */
export const WAIT_DEFAULT_S = 90;
export const WAIT_MOST_S = 600;
/** How often a waiting verb reads its run's state. */
export const WAIT_POLL_MS = 200;
/** The seven stream modes of the bench's runs (D2, D17). */
export const BENCH_STREAM_MODES = [
	"values",
	"updates",
	"tasks",
	"checkpoints",
	"custom",
	"events",
	"messages-tuple",
] as const;
/** Outside runs: a page of the threads that moved, read page by page (D19). */
export const MOVED_THREADS_PAGE = 20;
/** `show`'s run list and `@interrupted`'s length. */
export const SHOW_RUNS_MAX = 20;
/** The most runs scanned to name or find a run. */
export const RUNS_SCAN_MAX = 10_000;
/** The `started_by` of the bench's own runs (D17). */
export const BENCH_STARTER = "graph-bench";
/** A run's stream that drops is joined again by its last event id, at most this many times, this far apart (D17). */
export const REJOINS_MOST = 60;
export const REJOIN_PAUSE_MS = 1_000;
/** The most checkpoints read from an outside run's history (D19); Python answers one unless asked. */
export const HISTORY_STATES_MAX = 200;
/** A run's stream must name its run within this long (D20, R21). */
export const RUN_START_LIMIT_MS = 15_000;
/** How long a start waits for what the server says of the run it just made. */
export const RUN_FACTS_LIMIT_MS = 1_000;
/** The records' meta key, per server URL, of when its threads were last looked at: one that moved since is looked at (D19, R17). */
export const OBSERVED_SINCE_KEY = "observed_since:";
/** The sprint that builds each later form of `show` (the roadmap: gb-cost-cache 4); none left after sprint 6 but the lens. */
export const SPRINT_OF_FORM: Record<string, number> = {
	lens: 4,
};
/** The `--max` a refused value's next: line offers (v1-F6). */
export const SHOW_MAX_EXAMPLE = 500;
/** A join's replay arrives at once: a part this long after the one before is live again (calls#D3, T14). */
export const REPLAY_GAP_MS = 250;
/** A version 6 UUID counts from the Gregorian calendar's first day. */
export const MS_FROM_1582_TO_1970 = 12_219_292_800_000;
/** The records folder's input skeletons, one per graph (fixes#D7). */
export const EXAMPLES_DIR = "examples";
/** A thread's history read whole at a run's end, a page at a time (graph-bench-state#D1). */
export const HISTORY_PAGE_STATES = 100;
/** T83: how long a seeded run's end waits for the intake to make its run from the hook's invoke line (it reads every 1 s). */
export const SEEDED_ROW_WAIT_MS = 10_000;
export const HISTORY_PAGES_MOST = 50;
/** What the hooks wrote of a run that ended is all read by then: past it, only a row added to it has it looked at again. */
export const RUN_SETTLES_MS = 600_000;
/** The Runs page: the rows one part of a range sends at most, whole runs, the newest first. */
export const RANGE_ROWS_MOST = 3_000;
/** A range's divider says so much of a question's payload; the run's own read has it whole. */
export const INTERRUPT_CHARS = 300;
/** The ranges kept as last read: a page's, and those it went through. */
export const RANGES_KEPT_MOST = 8;
/** The outermost runs whose rows are kept in memory, past those of the range read: weeks of a busy project. */
export const RANGE_RUNS_KEPT_MOST = 4_000;

/** The last minutes keep a run still under way as they begin, when it began no longer than this before. */
export const UNDER_WAY_BEFORE_MS = 60 * 60_000;
