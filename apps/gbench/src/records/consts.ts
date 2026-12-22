/** The records' schema version; a database written by a newer one is refused (see-graph#D10); an older one is upgraded in place by the writer (calls#D10, call-labs#D13, experiments#D13, graph-bench-state#D16, capture-hook#D24, recording#D6); 8 clears what was recorded before blocks (recording-storage#1241); 9 drops the old experiments' tables (node-replay#D11); 10 every experiment made before it; 11 the store capture's entries, store calls, snapshots and items, and drops every experiment again (store-capture §3a). */
export const RECORDS_SCHEMA_VERSION = 11;
/** How long a read-only reader waits on the writer's lock. */
export const RECORDS_BUSY_TIMEOUT_MS = 2_000;

/** Where the project's spending cap is kept, in `meta`; `cost/` reads and sets it. */
export const SPENDING_CAP_KEY = "spending_cap";
/** Beside it: the dollars spent on experiments an upgrade dropped, which still count. */
export const SPENT_ON_DROPPED_KEY = "spent_on_dropped";
/** The last upgrade that dropped the experiments made before it: when, formats, how many, the copy (ExperimentsDropped). */
export const EXPERIMENTS_DROPPED_KEY = "experiments_dropped";
/** And those paid with nothing kept: replays that failed, runs with recording off. */
export const SPENT_UNKEPT_KEY = "spent_unkept";
/** When `purge --all` last counted the budget's spend from nothing again. */
export const SPEND_RESET_KEY = "spend_reset";
/** What a graph's last run with recording off cost, by graph: what its next one may. */
export const UNKEPT_RUN_KEY = "unkept_run";
