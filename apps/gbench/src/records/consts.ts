/** The records' schema version; a database written by a newer one is refused (see-graph#D10); an older one is upgraded in place by the writer (calls#D10, call-labs#D13, experiments#D13, graph-bench-state#D16, capture-hook#D24, recording#D6); 8 clears what was recorded before blocks (recording-storage#1241); 9 drops the old experiments' tables (node-replay#D11). */
export const RECORDS_SCHEMA_VERSION = 9;
/** How long a read-only reader waits on the writer's lock. */
export const RECORDS_BUSY_TIMEOUT_MS = 2_000;
