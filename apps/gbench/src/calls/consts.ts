/** What a call's parameters can't say: LangChain's stream does not carry them (calls#D2, #D14). */
export const NOT_IN_STREAM = ["tools", "tool_choice", "thinking or effort"];
/** show's output, about 2k tokens of four characters (calls#D6, #D19). */
export const SHOW_CHARS_DEFAULT = 8_000;
export const CHARS_PER_TOKEN = 4;
/** A tool's output or a custom event's data, cut, in a row. */
export const PREVIEW_CHARS = 80;
/** The most checkpoints read from an outside run's history (calls#D18). */
export const HISTORY_STATES_MAX = 200;
/** A call still answering when its run ended without an error (calls#D17). */
export const END_NOT_SEEN = "its end was not seen by the bench";
/** What a call's or a block's text gives way to under the cap: its lines' frame, the address and the cap's own notice. */
export const FRAME_MARGIN_CHARS = 400;
/** The least of a block's text shown, however many blocks share the cap. */
export const MIN_BLOCK_CHARS = 80;
/** The most runs of a graph scanned for a thread's earlier turn (graph-bench-state#D8). */
export const RUNS_ON_THREAD_MAX = 10_000;
/** The most runs of a recording read for when each graph last ran (T133). */
export const RECORDING_RUNS_MAX = 10_000;
/** How often the instance reads the capture hook's files (capture-hook#D6). */
export const CAPTURE_INTAKE_EVERY_MS = 1_000;
/** Days a captured call is kept when the folder set no other (capture-hook#D14). */
export const CAPTURE_RETENTION_DAYS_DEFAULT = 7;
/** What a captured call whose `done` never came is stored with (capture-hook#D24). */
export const CAPTURE_INCOMPLETE = "incomplete";
