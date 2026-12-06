/** How long the page waits before reading a call again after a failed read (V4-2). */
export const OPENED_CALL_RETRY_MS = 2_000;
/** A block longer than this folds, with "show all" (US9, Calls QA #17). */
export const BLOCK_FOLD_CHARS = 1_000;
/** A block shorter than this is never "same as" an earlier one: a repeated "ok" says nothing (US9, Calls QA #18). */
export const SAME_AS_MIN_CHARS = 40;
