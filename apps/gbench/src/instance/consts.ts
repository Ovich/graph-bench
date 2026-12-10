/** The instances' port range (grounding#D19): a folder's port is its realpath hashed into it; the next free one when taken. */
export const INSTANCE_PORT_FIRST = 47_100;
export const INSTANCE_PORT_COUNT = 500;
/** A one-time link expires unused after this long (grounding#D20). */
export const LINK_LIFETIME_MS = 15 * 60_000;
/** How long `gbench` waits for a started instance to answer, and `--stop` for one to end. */
export const INSTANCE_START_LIMIT_MS = 10_000;
export const INSTANCE_STOP_LIMIT_MS = 5_000;
/** How long `gbench` waits for a live instance holding its port to answer before it says it is busy (field-019#D18). */
export const INSTANCE_BUSY_WAIT_MS = 10_000;
/** One request from the CLI to its instance. */
export const INSTANCE_REQUEST_TIMEOUT_MS = 1_000;
/** How long the first verbs wait on the instance's start attach, so its rows come before theirs (experience-fixes#D16, w3-R18). */
export const START_ATTACH_BOUND_MS = 5_000;
export const SESSION_COOKIE = "gbench_session";
/** Every verb is bounded at 90 s by default (PD §D5); `wait --for` at most 600 (see-graph#D20). */
export const VERB_BOUND_DEFAULT_S = 90;
export const VERB_BOUND_MAX_S = 600;
/** The CLI holds a verb's request this long past the verb's own bound (see-graph#D11). */
export const VERB_HOLD_MARGIN_S = 5;
/** The read API's page sizes (see-graph#D25). */
export const NEWEST_RUNS_SIZE = 20;
export const ACTIVITY_TAIL_SIZE = 50;
export const ACTIVITY_PAGE_MAX = 500;
/** How often the live feed checks the records for a change (see-graph#D25). */
export const LIVE_CHECK_INTERVAL_MS = 250;
