import type { SampleRecord } from "../records";

/** What a replay cannot do before any spend, and the line to try instead: answered as a refusal, exit 2. */
export class ReplayRefused extends Error {
	/** The dollars its calls cost before it ended, with no sample to hold them. */
	spent = 0;
	/** Why it failed, in the words every failure of its kind has; none where nothing was sent. */
	reason?: string;
	constructor(
		why: string,
		readonly next: string[] = [],
	) {
		super(why);
	}
}

/** A replay that met no server where its version's was: not the version's doing, and sent again once on its server now. */
export class ReplayUnreachable extends ReplayRefused {}

/** A replay that came to a step nobody said is safe to run: stopped before it, and every other with it. */
export class ReplayUnsafe extends ReplayRefused {}

/** A replay that was sent and failed: its spend is real, its answer exit 1. */
export class ReplayFailed extends ReplayRefused {}

/** A replay the model's API refused for its rate or capacity limit: sent again later, never a failure. */
export class ReplayRateLimited extends ReplayFailed {
	constructor(
		why: string,
		/** What the API asked to wait, when it said. */
		readonly retryAfterMs?: number,
	) {
		super(why);
	}
}

/** A replay stopped at the time limit: no sample, the version's doing or not. */
export class ReplayTooLong extends ReplayFailed {}

/** A replay the version's own run failed: the sample is kept, with its error, and counts. */
export class ReplayCrashed extends ReplayFailed {
	constructor(
		why: string,
		next: string[],
		readonly sample: Omit<SampleRecord, "at"> & { failed: string },
	) {
		super(why, next);
	}
}
