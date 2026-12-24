// How long an answer may be, in the tokens `--max` counts.

/** What a token is counted as, where no model counts it. */
export const CHARS_PER_TOKEN = 4;
/** `show`'s cap when no `--max` is given: about 2k tokens, as every verb's output (D6, PD §3.10). */
export const SHOW_MAX_DEFAULT = 2_000;
