// A run that could not start (PD33), apart so the run-node seed can raise it without a cycle.
import type { EXIT } from "@graph-bench/contracts";

/** A run that could not start: its words, and the exit (1 failed, 2 refused, 5 server unreachable, PD33). */
export class RunStartFailed extends Error {
	constructor(
		message: string,
		readonly exit:
			| typeof EXIT.failed
			| typeof EXIT.refused
			| typeof EXIT.serverUnreachable,
	) {
		super(message);
	}
}
