// What a replay's error says of it (node-replay D): the version crashed, its own run having raised it, its code or what it
// sent; or it never came back, when the model's API or a tool's was down or never answered, a key was missing, or the run
// was cancelled. Read from the last model call the capture hook saw, then from the error's name and words.
import { isRateLimited } from "../lib/rate-limit";
import type { CapturedCallRecord } from "../records";

/** What the Agent Server's stream says of a run that raised: the exception's name, when it gives one, and its message. */
export interface RunError {
	name?: string;
	text: string;
}

/** The API's own refusals, not of what was sent: no right, too many, too long, broken. A 400 is about the request. */
const isRefusal = (status: number): boolean =>
	[401, 403, 408, 429].includes(status) || status >= 500;

/** A service down, in an error's name or words; one that refused more is `isRateLimited`. */
const DOWN =
	/unavailable|bad gateway|gateway time-?out|internal.?server.?error|\b(status|code|error)\W{0,12}(code\W{0,3})?5\d\d\b|^\W*5\d\d\b/i;

const KEY = "a key is missing or refused";
/** What no code of the version's can help, in an error's name or words, whoever raised it: the model's API or a tool's. */
const OUTSIDE: [Pick<RegExp, "test">, string][] = [
	[
		{ test: (said) => DOWN.test(said) || isRateLimited(undefined, said) },
		"a service was down or refused more",
	],
	[
		/authentication|permission.?denied|unauthorized|forbidden|api.?key|\b[A-Z][A-Z0-9]*_(KEY|TOKEN|SECRET)\b/i,
		KEY,
	],
	[
		/API(Connection|Timeout)|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|fetch failed|socket hang up|Connection (error|refused|reset)|ConnectError|ReadTimeout|ConnectTimeout/i,
		"a connection failed",
	],
];
const isKeyRefusal = (status: number): boolean =>
	status === 401 || status === 403;
const CANCELLED = /^(Cancelled|Abort|UserInterrupt|UserRollback)\w*$/;

/** Why the replay never came back, and whether a key is to be put right; nothing where the version crashed. */
export function lostCauseOf(
	{ name = "", text }: RunError,
	captured: readonly CapturedCallRecord[],
): { why: string; isKey?: true } | undefined {
	const last = captured.at(-1);
	if (last?.status !== undefined && isRefusal(last.status))
		return {
			why: `the model's API answered ${last.status}`,
			...(isKeyRefusal(last.status) ? { isKey: true } : {}),
		};
	if (CANCELLED.test(name)) return { why: "the run was cancelled" };
	// the API found what was sent wrong: the version's, whatever the words
	if (/BadRequest|\b400\b/.test(`${name} ${text.slice(0, 40)}`))
		return undefined;
	const why = OUTSIDE.find(([said]) => said.test(name) || said.test(text))?.[1];
	return why ? { why, ...(why === KEY ? { isKey: true } : {}) } : undefined;
}

/** The model's API asked for fewer at once: how long it asked to be left alone, when it said (`retry-after`, seconds). */
export function rateLimitOf(
	{ name = "", text }: RunError,
	captured: readonly CapturedCallRecord[],
): { retryAfterMs?: number } | undefined {
	const last = captured.at(-1);
	if (!isRateLimited(last?.status, name) && !isRateLimited(undefined, text))
		return undefined;
	const seconds = Number(last?.responseHeaders?.["retry-after"]);
	return seconds > 0 ? { retryAfterMs: seconds * 1000 } : {};
}
