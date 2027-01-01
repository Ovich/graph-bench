// What went wrong in this process outside any verb (a rejected background job, a write the disk refused): kept, so the
// process goes on and `doctor` can say it, never swallowed nor fatal.

export interface ProcessFault {
	where: string;
	what: string;
	at: string;
}

let lastFault: ProcessFault | undefined;

const faultOf = (where: string, error: unknown): ProcessFault => ({
	where,
	what: error instanceof Error ? error.message : String(error),
	at: new Date().toISOString(),
});

/** Keeps a fault, a thread's of this process included, the latest standing, and writes it to stderr. */
export function keepFault(fault: ProcessFault): void {
	lastFault = fault;
	process.stderr.write(`${fault.at} ${fault.where}: ${fault.what}\n`);
}

/** Keeps what an error says as a fault. */
export const noteProcessFault = (where: string, error: unknown): void =>
	keepFault(faultOf(where, error));

/** The latest fault, as one line; undefined while none came. */
export function processFaultLine(): string | undefined {
	return lastFault && `${lastFault.where}: ${lastFault.what} (${lastFault.at})`;
}

/** Each rejection or exception nothing caught in this thread told as a fault; the thread never dies of it. */
export function onUncaught(tell: (fault: ProcessFault) => void): void {
	process.on("unhandledRejection", (reason) =>
		tell(faultOf("a background job failed", reason)),
	);
	process.on("uncaughtException", (error) =>
		tell(faultOf("a background job threw", error)),
	);
}

/** A rejection or exception nothing caught is kept as a fault: the process that holds the records never dies of it. */
export const keepProcessAlive = (): void => onUncaught(keepFault);
