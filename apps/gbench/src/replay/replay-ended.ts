import type { SampleRecord } from "../records";

/** How a replay ended with no sample that counts, or with one its version's own run failed. */
type ReplayEnd =
	/** It cannot be done, said before any spend, with the line to try instead: a refusal, exit 2. */
	| { kind: "refused" }
	/** It met no server where its version's was: not the version's doing, and sent again once on its server now. */
	| { kind: "unreachable" }
	/** Its server took a request and answered nothing in time, still up: the line stops, no progress (V8-1). */
	| { kind: "unanswered" }
	/** It came to a step nobody said is safe to run: stopped before it, and every other with it. */
	| { kind: "unsafe" }
	/** It was sent and failed, not by the version's doing: its spend is real, its answer exit 1. */
	| { kind: "failed" }
	/** The model's API refused it for its rate or capacity limit: sent again later, never a failure. */
	| { kind: "limited"; retryAfterMs?: number }
	/** Stopped at the time limit: no sample, the version's doing or not. */
	| { kind: "tooLong" }
	/** The version's own run failed: the sample is kept, with its error, and counts. */
	| { kind: "crashed"; sample: Omit<SampleRecord, "at"> & { failed: string } };

/** Thrown by a replay that ended as `end` says. */
export class ReplayEnded extends Error {
	/** The dollars its calls cost before it ended, with no sample to hold them. */
	spent = 0;
	/** Why it failed, in the words every failure of its kind has; none where nothing was sent. */
	reason?: string;
	constructor(
		readonly end: ReplayEnd,
		why: string,
		readonly next: string[] = [],
	) {
		super(why);
	}

	/** It was sent: what it met is a failed line (exit 1), not a refusal. */
	get wasSent(): boolean {
		return SENT.has(this.end.kind);
	}
}

const SENT = new Set<ReplayEnd["kind"]>([
	"failed",
	"limited",
	"tooLong",
	"crashed",
]);
