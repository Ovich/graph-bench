/** Refused for less than this since the last answer reads reloading; this long or more, can't reach (plan D12, PD75). */
export const CANT_REACH_AFTER_MS = 5_000;
/** The tried-at-start address while nothing is attached (D23, D40 (4)). */
export const DEFAULT_SERVER = "localhost:2024";
/** The environment variable whose value is sent as `Authorization` to every attached server (D13). */
export const AUTH_ENV = "GBENCH_ATTACH_AUTHORIZATION";
/** The instance watch's period, per attached server (D12). */
export const SERVER_WATCH_EVERY_MS = 1_000;
/** The records' meta key of the last Activity seq the bare verb's brief covered (D23), and the most notices it lists. */
export const LAST_BRIEF_SEQ = "last_brief_seq";
export const BRIEF_NOTICES_MAX = 50;
/** How deep an input schema is followed to build an example (R18). */
export const SCHEMA_DEPTH_MOST = 8;
/** How many of a graph's newest runs are read for an input to reuse (D16). */
export const RECORDED_INPUTS_SCAN = 50;
/** A graph_id the bench attaches (SECURITY.md): it goes bare into addresses and printed command lines. */
export const COMMAND_SAFE_GRAPH_ID = /^[A-Za-z0-9_.-]+$/;
