/** The person's own LangGraph dev server's port: never a version's (node-replay#D3). */
export const FORBIDDEN_PORT = 2024;
export const FREE_PORT_TRIES = 20;
/** How long a version's server has to answer `/ok` by default: a cold start takes 30 s and more. */
export const READY_LIMIT_DEFAULT_S = 300;
/** How long an install may run (AGENTS rule 5). */
export const INSTALL_LIMIT_S = 300;
/** How long the replays out on a server are waited for before it is stopped: twice a replay's run limit. */
export const BACK_LIMIT_MS = 10 * 60_000;
/** One `/ok` probe, one connect. */
export const READY_PROBE_LIMIT_MS = 2_000;
/** How long a stopped server's port has to come free. */
export const PORT_FREE_LIMIT_MS = 10_000;
/** A switch to another commit that takes longer, its install included, is told. */
export const SWITCH_SAID_S = 20;
/** What a LangGraph dev server keeps beside the code: the threads and the store of the runs before. */
export const SERVER_STATE_FOLDER = ".langgraph_api";
/** The name the pinned original takes (node-replay#D2). */
export const ORIGINAL_NAME = "original";
/** Inside the project's capture folder, each version server's own (store-capture §5): `versions/<version>/`. */
export const VERSIONS_CAPTURE_FOLDER = "versions";
/** Inside the project's records folder, the replays' seed files (store-capture §5). */
export const STORE_SEEDS_FOLDER = "store-seeds";
/** A seeded run's replay id begins so (CLI decision 10): its invoke is kept as an entry of its own run, never a sample's. */
export const SEEDED_RUN_PREFIX = "seeded-run:";
