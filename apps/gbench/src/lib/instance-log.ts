// The instance's own log, beside its records (SH-MJ1): what a verb could not do, with its stack, and the internal cause a
// line's words leave out (V8-1); rotated as a version's log (T59b).
import { join } from "node:path";
import { appendRotated } from "./logged-command";

export const instanceLogIn = (recordsFolder: string): string =>
	join(recordsFolder, "instance.log");

/** One line, `<ISO> <what>: <cause>`, its cause an error's stack when it has one. */
export function logToInstance(
	recordsFolder: string,
	at: Date,
	what: string,
	cause: unknown,
): void {
	const said = cause instanceof Error ? (cause.stack ?? cause.message) : cause;
	appendRotated(
		instanceLogIn(recordsFolder),
		`${at.toISOString()} ${what}: ${said}\n`,
	);
}
