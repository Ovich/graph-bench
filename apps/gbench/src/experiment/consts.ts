/** The involve mode a mandate without one takes (D2). */
export const INVOLVE_DEFAULT = "on [keep, out-of-mandate, against-good]";
/** `gbench wait '@exp'`: its default and most, in seconds (D17, G2-D40 (7)). */
export const WAIT_DEFAULT_S = 90;
export const WAIT_MOST_S = 600;
/** How often `wait '@exp'` reads the records while it waits. */
export const WAIT_POLL_MS = 250;
/** A reply in `--brief`, cut to this many characters (D18). */
export const BRIEF_REPLY_CHARS = 600;
/** The tries a brief shows per variant: the failed and differing first, so a cut never hides the odd one out. */
export const BRIEF_TRIES = 5;
/** The line every stop's answer adds, the agent's way to lift it (D15). */
export const ASK_HINT =
	"hint: ask the human, then: gbench human '<your question>' --answer '<their words>'";
/** An `ask`'s answer: the question is already recorded with it (ideas-and-judge#1265). */
export const ANSWER_HINT =
	"hint: once the human answered: gbench human --answer '<their words>'";
/** A waiting proposal's or keep's: only the human's decision on it settles it (ideas-and-judge#1265). */
export const decideHint = (version: string): string =>
	`hint: ask the human, then: gbench decide ${version} continue|keep|drop --agreed '<their words>'`;
/** The waiting line every exit 7 prints (D19, D35 (1)). */
export const WAIT_LINE = "gbench wait '@exp'";
/** The hint a send with no experiment, or a malformed mandate, points to (D12, §6). */
export const HELP_LINE = "gbench experiment --help";
/** A self-check holds when its win rate's interval holds 50 % and the judges pick the same this share of pairs shown both ways round. */
export const SELF_CHECK_CONSISTENCY_LEAST = 0.7;
/** A single grader holds when fresh judges grading the same replies again give the same grade this share of them… */
export const SELF_CHECK_RETEST_EXACT_LEAST = 0.7;
/** …and a grade within one this share. */
export const SELF_CHECK_RETEST_WITHIN_LEAST = 0.9;
/** Samples a case the baseline is drawn with, as a comparison takes by default. */
export const BASELINE_TRIES = 3;
