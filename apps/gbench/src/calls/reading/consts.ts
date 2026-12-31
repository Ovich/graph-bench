/** What a call's parameters can't say: LangChain's stream does not carry them (calls#D2, #D14). */
export const NOT_IN_STREAM = ["tools", "tool_choice", "thinking or effort"];
/** show's output, about 2k tokens of four characters (calls#D6, #D19). */
export const SHOW_CHARS_DEFAULT = 8_000;
/** A tool's output or a custom event's data, cut, in a row. */
export const PREVIEW_CHARS = 80;
/** What a call's or a block's text gives way to under the cap: its lines' frame, the address and the cap's own notice. */
export const FRAME_MARGIN_CHARS = 400;
/** The least of a block's text shown, however many blocks share the cap. */
export const MIN_BLOCK_CHARS = 80;
/** The most runs of a graph scanned for a thread's earlier turn (graph-bench-state#D8). */
export const RUNS_ON_THREAD_MAX = 10_000;
