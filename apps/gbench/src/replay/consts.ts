/** node-replay#D9: scratch samples of one case on one version, outside an experiment. */
export const SCRATCH_SAMPLES_MOST = 3;
/** How long one replayed run may stream (AGENTS rule 5). */
export const REPLAY_RUN_LIMIT_S = 300;
/** How long a sample waits for the capture hook's lines of its last calls to be read (AGENTS rule 5). */
export const CAPTURE_SETTLE_MS = 3_000;
/** The pause between two reads of a version's server still loading its graphs (SH-MJ1). */
export const WARMING_PAUSE_MS = 500;
