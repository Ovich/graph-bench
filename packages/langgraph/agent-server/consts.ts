/** How long `connect` keeps trying, all candidates included, when the caller names no bound (PD33). */
export const CONNECT_TIMEOUT_MS = 5_000;
/** One request's own bound, under the connect's. */
export const REQUEST_TIMEOUT_MS = 1_500;
/**
 * A schemas read's own bound: a JS server infers an Annotation graph's schemas in a worker on the first read, up to its
 * `LANGGRAPH_SCHEMA_RESOLVE_TIMEOUT_MS` (30 s by default).
 */
export const SCHEMAS_READ_LIMIT_MS = 60_000;
/**
 * A drawing read's own bound (D1-6): one read a person or a verb waits on, never a watch tick, so the watch's 1.5 s would
 * cut a server's prompt answer whenever the bench's own loop is held up (a busy instance answered in 3-8 s, 502 each time).
 */
export const DRAWING_READ_LIMIT_MS = 15_000;
/** The pause between two rounds over the candidates (a JS server reloading refuses for about 2.4 s, #1118). */
export const RETRY_PAUSE_MS = 300;
/** `/assistants/search` page size, and the most pages read. */
export const ASSISTANTS_PAGE_SIZE = 100;
export const ASSISTANTS_PAGES_MAX = 20;
