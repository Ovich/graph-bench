/** The newest runs a list says: the selector's, a graph's own. */
export const NEWEST_RUNS_SIZE = 20;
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
