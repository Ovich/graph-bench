/** How long doctor tries each server, all loopback hosts included. */
export const DOCTOR_CONNECT_TIMEOUT_MS = 3_000;
/** What the bench can't see of a run's calls (calls#D20, PD105). */
export const CALLS_NOT_SEEN_LINE =
	"calls: model calls made outside LangChain (a provider's SDK called in a node) can't be seen; the node's duration is all the bench has of them";
/** The same line once the capture hook is loaded: its calls are read where they leave the process. */
export const CALLS_CAPTURED_LINE = "calls: captured at the HTTP layer";
/** The registry's answer for the newest graph-bench, its `version` field (field-019#D8). */
export const LATEST_VERSION_URL =
	"https://registry.npmjs.org/graph-bench/latest";
export const LATEST_VERSION_FETCH_TIMEOUT_MS = 2_000;
/** The newest version is asked of npm at most this often. */
export const UPDATE_CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
/** Where the answer is kept, in the folder that holds `projects/`. */
export const LATEST_VERSION_CACHE_FILE = "latest-version.json";
