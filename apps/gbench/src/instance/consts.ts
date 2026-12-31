/** The instances' port range (grounding#D19): a folder's port is its realpath hashed into it; the next free one when taken. */
export const INSTANCE_PORT_FIRST = 47_100;
export const INSTANCE_PORT_COUNT = 500;
/** How long one asked to stop has to end its process: past a long synchronous read (30 s seen), inside a verb's 90 s. */
export const INSTANCE_STOP_LIMIT_MS = 45_000;
/** How long a command takes to end by its tree an instance it replaces that is still up at the stop limit (IS-1): the
 * system's end of the tree, then its process confirmed gone. */
const INSTANCE_FORCED_END_MS = 15_000;
/** How long `gbench` waits for a live instance holding its port to answer before it says it is busy (field-019#D18), the
 * same for every verb (T38): past it, nothing was sent, and the answer says so. */
export const INSTANCE_BUSY_WAIT_MS = 30_000;
/** How long `gbench` waits for a started instance to answer, its own or another command's: T38's one bound (T102), a
 * start busy reading its records being no broken bench. */
export const INSTANCE_START_LIMIT_MS = INSTANCE_BUSY_WAIT_MS;
/** How long a command waits, all told, on a busy instance and on another command's replacement of it: one deadline set
 * by `call()`, each wait taking what is left (T38). */
export const INSTANCE_WAITS_LIMIT_MS =
	INSTANCE_BUSY_WAIT_MS + INSTANCE_STOP_LIMIT_MS;
/** How long a command waits, from its first wait on, for a bench upgrading its records (UP-1): agents' tools cut a command
 * at 2 minutes. */
export const INSTANCE_UPGRADE_WAIT_MS = 90_000;
/** The longest a command takes to reach its instance: its waits, then a replacement of its own (a stop, a start). */
export const INSTANCE_REACH_LIMIT_MS =
	INSTANCE_WAITS_LIMIT_MS +
	INSTANCE_STOP_LIMIT_MS +
	INSTANCE_FORCED_END_MS +
	INSTANCE_START_LIMIT_MS;
/** A start lock this old is left over: a replacement's stop and start both fit in it, with room. */
export const START_LOCK_STALE_MS =
	INSTANCE_STOP_LIMIT_MS +
	INSTANCE_FORCED_END_MS +
	INSTANCE_START_LIMIT_MS +
	5_000;
/** How long an instance waits for its own pid in its record, which the command that starts it writes last. */
export const OWN_PID_RECORDED_WITHIN_MS = 10_000;
/** One request from the CLI to its instance. */
export const INSTANCE_REQUEST_TIMEOUT_MS = 1_000;
/** How long the first verbs wait on the instance's start attach, so its rows come before theirs (experience-fixes#D16, w3-R18). */
export const START_ATTACH_BOUND_MS = 5_000;
/** Every verb is bounded at 90 s by default (PD §D5); `wait --for` at most 600 (see-graph#D20). */
export const VERB_BOUND_DEFAULT_S = 90;
export const VERB_BOUND_MAX_S = 600;
/** The CLI holds a verb's request this long past the verb's own bound (see-graph#D11). */
export const VERB_HOLD_MARGIN_S = 5;
/** The read API's page sizes (see-graph#D25). */
export const NEWEST_RUNS_SIZE = 20;
/** The commands the page lists: the newest. */
export const COMMANDS_LISTED_MOST = 500;
export const ACTIVITY_TAIL_SIZE = 50;
export const ACTIVITY_PAGE_MAX = 500;
/** How often the live feed checks the records for a change (see-graph#D25). */
export const LIVE_CHECK_INTERVAL_MS = 250;
/** `start`, `try` and `finish` answer within 90 s, done or saying how far they are (T47, `experiment/working.ts`); `why`
 * waits on its one model call: this hold only ends a line whose bench never answers. */
export const WORK_HOLD_MS = 12 * 60 * 60_000;
/** How often the hook settings of every checkout are kept, for the whole project (T19). */
export const KEEP_HOOK_SETTINGS_EVERY_MS = 30_000;
