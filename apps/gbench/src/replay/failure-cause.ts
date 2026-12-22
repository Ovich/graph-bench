// Whose doing a replay's error is (node-replay D): the version's own when its run raised it, its code or what it sent; not
// when the model's API or a tool's was down or never answered, a key was missing, or the run was cancelled. Read from the last model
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

/** What no code of the version's can help, in an error's name or words, whoever raised it: the model's API or a tool's. */
const OUTSIDE: [RegExp, string][] = [
	[
		/overload|throttl|exhausted|unavailable|too many requests|rate.?limit|quota|bad gateway|gateway time-?out|internal.?server.?error|\b(status|code|error)\W{0,12}(code\W{0,3})?(429|5\d\d)\b|^\W*(429|5\d\d)\b/i,
		"a service was down or refused more",
	],
	[
		/authentication|permission.?denied|unauthorized|forbidden|api.?key|\b[A-Z][A-Z0-9]*_(KEY|TOKEN|SECRET)\b/i,
		"a key is missing or refused",
	],
	[
		/API(Connection|Timeout)|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|fetch failed|socket hang up|Connection (error|refused|reset)|ConnectError|ReadTimeout|ConnectTimeout/i,
		"a connection failed",
	],
];
const CANCELLED = /^(Cancelled|Abort|UserInterrupt|UserRollback)\w*$/;

/** Why the error is not the version's, or nothing: then it is, and its sample counts as failed. */
export function outsideCauseOf(
	{ name = "", text }: RunError,
	captured: readonly CapturedCallRecord[],
): string | undefined {
	const last = captured.at(-1);
	if (last?.status !== undefined && isRefusal(last.status))
		return `the model's API answered ${last.status}`;
	if (CANCELLED.test(name)) return "the run was cancelled";
	// the API found what was sent wrong: the version's, whatever the words
	if (/BadRequest|\b400\b/.test(`${name} ${text.slice(0, 40)}`))
		return undefined;
	return OUTSIDE.find(([said]) => said.test(name) || said.test(text))?.[1];
}

/** A rate or capacity limit, by any provider: no failure, a wait. */
const LIMITED =
	/overload|throttl|exhausted|too many requests|rate.?limit|quota|capacity|concurrent requests|\b(429|529)\b/i;

/** The model's API asked for fewer at once: how long it asked to be left alone, when it said (`retry-after`, seconds). */
export function rateLimitOf(
	{ name = "", text }: RunError,
	captured: readonly CapturedCallRecord[],
): { retryAfterMs?: number } | undefined {
	const last = captured.at(-1);
	const isLimited =
		last?.status === 429 ||
		last?.status === 529 ||
		LIMITED.test(name) ||
		LIMITED.test(text);
	if (!isLimited) return undefined;
	const seconds = Number(last?.responseHeaders?.["retry-after"]);
	return seconds > 0 ? { retryAfterMs: seconds * 1000 } : {};
}
