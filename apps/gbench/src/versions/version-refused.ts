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

/** V7-4: its server ended before it answered, its code failing at load: a failure (exit 1), the line no use until it is fixed. */
export class VersionServerEnded extends VersionRefused {
	constructor(why: string) {
		super(why, []);
	}
}
