/** The records' schema version; a database written by a newer one is refused (see-graph#D10). */
export const RECORDS_SCHEMA_VERSION = 1;
/** How long a read-only reader waits on the writer's lock. */
export const RECORDS_BUSY_TIMEOUT_MS = 2_000;
