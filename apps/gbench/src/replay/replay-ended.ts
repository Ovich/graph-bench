import type { SampleRecord } from "../records";

/** How a replay ended with no sample that counts, or with one its version's own run failed. */
type ReplayEnd =
	/** It cannot be done, said before any spend, with the line to try instead: a refusal, exit 2. */
	| {
			kind: "refused" /** The version whose graph has no such step (runs-cases-waves, rule 9). */;
			stepGoneFrom?: string;
	  }
	/** It came to a step nobody said is safe to run: stopped before it, and every other with it. */
	| { kind: "unsafe" }
	/** The model's API refused it for its rate or capacity limit: sent again later, never a failure. */
	| { kind: "limited"; retryAfterMs?: number }
	/** It never came back (the network, a key, the server, the time limit): not counted, and the same line sends it again;
	 * `putRight`, what to mend first when it is a key. */
	| { kind: "lost"; putRight?: string }
	/** The version's own run failed: the sample is kept, with its error, and counts. */
	| { kind: "crashed"; sample: Omit<SampleRecord, "at"> & { failed: string } };

/** Thrown by a replay that ended as `end` says. */
export class ReplayEnded extends Error {
	/** The dollars its calls cost before it ended, with no sample to hold them. */
	spent = 0;
	constructor(
		readonly end: ReplayEnd,
		why: string,
		readonly next: string[] = [],
	) {
		super(why);
	}
}
