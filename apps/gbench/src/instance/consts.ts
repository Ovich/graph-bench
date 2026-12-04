/** The instances' port range (grounding#D19): a folder's port is its realpath hashed into it; the next free one when taken. */
export const INSTANCE_PORT_FIRST = 47_100;
export const INSTANCE_PORT_COUNT = 500;
/** A one-time link expires unused after this long (grounding#D20). */
export const LINK_LIFETIME_MS = 15 * 60_000;
/** How long `gbench` waits for a started instance to answer, and `--stop` for one to end. */
export const INSTANCE_START_LIMIT_MS = 10_000;
export const INSTANCE_STOP_LIMIT_MS = 5_000;
/** One request from the CLI to its instance. */
export const INSTANCE_REQUEST_TIMEOUT_MS = 1_000;
export const SESSION_COOKIE = "gbench_session";
