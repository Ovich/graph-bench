/** An experiment verb refused before it changed anything or sent anything: why, and the line that gets past it. */
export class ExperimentRefused extends Error {
	constructor(
		message: string,
		readonly next: string[],
	) {
		super(message);
	}
}
