/** Refused for less than this since the last answer reads reloading; this long or more, can't reach (plan D12, PD75). */
export const CANT_REACH_AFTER_MS = 5_000;
/** The tried-at-start address while nothing is attached (D23, D40 (4)). */
export const DEFAULT_SERVER = "localhost:2024";
/** The environment variable whose value is sent as `Authorization` to every attached server (D13). */
export const AUTH_ENV = "GBENCH_ATTACH_AUTHORIZATION";
/** The instance watch's period, per attached server (D12). */
export const SERVER_WATCH_EVERY_MS = 1_000;
