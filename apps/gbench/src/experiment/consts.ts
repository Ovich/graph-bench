/** Criteria graded by an LLM a rubric holds at most; programmatic checks, any number (the tag's JUDGED_MOST). */
export const LLM_CRITERIA_MOST = 5;
/** Samples a case and version one round asks for at most. */
export const ROUND_N_MOST = 20;
/** Samples a round replays at once. */
export const SAMPLES_AT_ONCE = 4;
/** How long a round starts new samples (AGENTS rule 5): the rest come with `--missing`. */
export const ROUND_LIMIT_S = 900;
/** How often `wait '@exp'` reads whether the person answered. */
export const WAIT_POLL_MS = 1_000;
/** How long `wait '@exp'` waits by default. */
export const WAIT_DEFAULT_S = 90;
/** The draft's first line, as a `next:` line shows it. */
export const DRAFT_LINE =
	"gbench experiment '<question>' --cases <tag> [--test <tag>] --why '<why>'";
