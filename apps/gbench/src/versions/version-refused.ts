/** What a version verb cannot do, and the line to try instead: the verb answers it as a refusal, exit 2. */
export class VersionRefused extends Error {
	constructor(
		why: string,
		readonly next: string[],
	) {
		super(why);
	}
}
