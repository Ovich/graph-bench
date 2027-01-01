import { saysPackageAbsent } from "./server-failure";

/** What a version verb cannot do, and the line to try instead: the verb answers it as a refusal, exit 2. */
export class VersionRefused extends Error {
	constructor(
		why: string,
		readonly next: string[],
		/** The version that has this very code already, when that is why. */
		readonly twin?: string,
	) {
		super(why);
	}
}

/** V7-4, V8-7: what a server that ended at load asks before the same line runs again: the hint over its `next:` line. */
export const FIX_AT_LOAD = "fix the code its log names and commit, then:";

/** Its server didn't start: what it ended on, or that it never answered. */
export class VersionNotReady extends VersionRefused {
	constructor(
		readonly version: string,
		why: string,
		next: string[] = [],
	) {
		super(why, next);
	}

	/** The error it ended on in a word, where it said one: `ImportError`; Node's bare `Error` says nothing, its code does. */
	get errorName(): string | undefined {
		const [said = ""] = this.message.split("; its log: ");
		if (/\bCannot find (?:module|package)\b/.test(said))
			return "module not found";
		if (saysPackageAbsent(said)) return "package not found";
		return /\b\w+(?:Error|Exception)\b|\bERR_\w+/.exec(said)?.[0];
	}

	/** What to do before a line tries it again; none where the same line may do. */
	get fixFirst(): string[] {
		return this.next;
	}

	/** The line that tries it again, under what to do first. */
	nextBefore(line: string): string[] {
		return [...this.fixFirst, line];
	}
}

/**
 * V7-4: its server ended before it answered, or answers and can't read the version's graph: a failure (exit 1). Its code failing at load, the line is no use until it is
 * fixed; the server's own start failing, the same line may do.
 */
export class VersionServerEnded extends VersionNotReady {
	constructor(
		version: string,
		why: string,
		private readonly isItsCode = true,
	) {
		super(version, why);
	}

	override get fixFirst(): string[] {
		return this.isItsCode ? [FIX_AT_LOAD] : [];
	}
}
