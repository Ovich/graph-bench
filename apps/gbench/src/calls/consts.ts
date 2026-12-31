/** The most checkpoints read from an outside run's history (calls#D18). */
export const HISTORY_STATES_MAX = 200;
/** A call still answering when its run ended without an error (calls#D17). */
export const END_NOT_SEEN = "its end was not seen by the bench";
/** The most runs of a recording read for when each graph last ran (T133). */
export const RECORDING_RUNS_MAX = 10_000;
/** How often the instance reads the capture hook's files (capture-hook#D6). */
export const CAPTURE_INTAKE_EVERY_MS = 1_000;
/** Days a captured call is kept when the folder set no other (capture-hook#D14). */
export const CAPTURE_RETENTION_DAYS_DEFAULT = 7;
/** What a captured call whose `done` never came is stored with (capture-hook#D24). */
export const CAPTURE_INCOMPLETE = "incomplete";
