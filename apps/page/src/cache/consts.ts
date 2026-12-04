/** A block's least part of its call's bar, so a short block stays visible (cost-cache#D20). */
export const CACHE_BLOCK_MIN_SHARE = 0.045;

/** The timeline's tick steps, the first giving at most six ticks. */
export const TIMELINE_STEPS_MS: readonly number[] = [
	100, 200, 500, 1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000,
];
