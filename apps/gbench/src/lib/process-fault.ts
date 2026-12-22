// What went wrong in this process outside any verb (a rejected background job, a write the disk refused): kept, so the
// process goes on and `doctor` can say it, never swallowed nor fatal.

let lastFault: { where: string; what: string; at: string } | undefined;

/** Keeps the fault, the latest standing, and writes it to stderr. */
export function noteProcessFault(where: string, error: unknown): void {
	const what = error instanceof Error ? error.message : String(error);
	lastFault = { where, what, at: new Date().toISOString() };
	process.stderr.write(`${lastFault.at} ${where}: ${what}\n`);
}

/** The latest fault, as one line; undefined while none came. */
export function processFaultLine(): string | undefined {
	return lastFault && `${lastFault.where}: ${lastFault.what} (${lastFault.at})`;
}

/** A rejection or exception nothing caught is kept as a fault: the process that holds the records never dies of it. */
export function keepProcessAlive(): void {
	process.on("unhandledRejection", (reason) =>
		noteProcessFault("a background job failed", reason),
	);
	process.on("uncaughtException", (error) =>
		noteProcessFault("a background job threw", error),
	);
}
