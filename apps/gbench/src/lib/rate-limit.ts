/** A rate or capacity limit in an error's name or words, by any provider; a 429 or 529 only beside a status word or first. */
const LIMIT_WORDS =
	/overload|throttl|exhausted|too many requests|rate.?limit|quota|capacity|concurrent requests|\b(status|code|error)\W{0,12}(code\W{0,3})?(429|529)\b|^\W*(429|529)\b/i;

/** The API asked for fewer at once (429 rate limit, 529 overloaded), by its status or its words: a wait, never a failure. */
export const isRateLimited = (status?: number, text = ""): boolean =>
	status === 429 || status === 529 || LIMIT_WORDS.test(text);
