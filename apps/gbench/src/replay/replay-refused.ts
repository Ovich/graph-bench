/** What a replay cannot do before any spend, and the line to try instead: answered as a refusal, exit 2. */
export class ReplayRefused extends Error {
	constructor(
		why: string,
		readonly next: string[],
	) {
		super(why);
	}
}

/** A replay that was sent and failed: its spend is real, its answer exit 1. */
export class ReplayFailed extends ReplayRefused {}
