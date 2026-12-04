/** A prefix's lifetime by its marker's ttl (cost-cache#D14). */
export const PREFIX_LIFETIME_MS = {
	"5m": 5 * 60_000,
	"1h": 60 * 60_000,
} as const;
/** The runs read for the project's calls still inside a prefix's lifetime. */
export const PROJECT_RUNS_MAX = 10_000;
/** The most markers the API takes (cost-cache#D17). */
export const MARKERS_MAX = 4;
/** How far back, in blocks, the API looks for an earlier marker's entry (cost-cache#D17). */
export const LOOKBACK_BLOCKS = 20;
/** D16's fix, as the developer reads it. */
export const DOUBLE_WRITE_FIX =
	"gate the second call until the first has begun";
