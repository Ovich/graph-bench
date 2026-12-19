// Whose doing a replay's error is (node-replay D): the version's own when its run raised it, its code or what it sent; not
// when the model's API refused or never answered, a connection broke, or the run was cancelled. Read from the last model
// call the capture hook saw, then from the error's name and words. The original is replayed on the same cases: what hits
// both versions alike counts for neither.
import type { CapturedCallRecord } from "../records";

/** What the Agent Server's stream says of a run that raised: the exception's name, when it gives one, and its message. */
export interface RunError {
	name?: string;
	text: string;
}

/** The API's own refusals, not of what was sent: no right, too many, too long, broken. A 400 is about the request. */
const isRefusal = (status: number): boolean =>
	[401, 403, 408, 429].includes(status) || status >= 500;

const REFUSED_BY_NAME =
	/^(RateLimit|Overloaded|InternalServer|ServiceUnavailable|Authentication|PermissionDenied)\w*(Error|Exception)$/;
const CONNECTION =
	/API(Connection|Timeout)|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|fetch failed|socket hang up|Connection (error|refused|reset)|ConnectError|ReadTimeout|ConnectTimeout/i;
const CANCELLED = /^(Cancelled|Abort|UserInterrupt|UserRollback)\w*$/;

/** Why the error is not the version's, or nothing: then it is, and its sample counts as failed. */
export function outsideCauseOf(
	{ name = "", text }: RunError,
	captured: readonly CapturedCallRecord[],
): string | undefined {
	const last = captured.at(-1);
	if (last?.status !== undefined && isRefusal(last.status))
		return `the model's API answered ${last.status}`;
	if (REFUSED_BY_NAME.test(name)) return `the model's API refused (${name})`;
	if (CONNECTION.test(`${name} ${text}`)) return "a connection failed";
	return CANCELLED.test(name) ? "the run was cancelled" : undefined;
}
