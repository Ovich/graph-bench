// Why an experiment's work stopped: what a line says, what to run next, and its exit code.
import { EXIT, type ExitCode } from "@graph-bench/contracts";

/** Why work stopped, what to run next, and how the line ends. */
export class Stopped extends Error {
	constructor(
		why: string,
		readonly next: string[],
		readonly exit: ExitCode = EXIT.refused,
	) {
		super(why);
	}
}
