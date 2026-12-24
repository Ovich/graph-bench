// Why an experiment's work stopped: what a line says, what to run next, and its exit code.
import { EXIT, type ExitCode, type VersionStop } from "@graph-bench/contracts";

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

/** Work the project's cap stopped: `needs`, the cap that takes it to its end; `isUnderway`, some of it was sent. */
export class OverCap extends Stopped {
	constructor(
		why: string,
		next: string[],
		readonly needs: number,
		readonly isUnderway: boolean,
	) {
		super(why, next);
	}
}

/** A version whose replays failed in a row or never came back; `stop`: that, in the few words its row has room for. */
export class VersionStopped extends Stopped {
	constructor(
		readonly version: string,
		readonly stop: Pick<VersionStop, "kind" | "words" | "fixFirst">,
		why: string,
		next: string[],
	) {
		super(why, next, EXIT.failed);
	}
}
