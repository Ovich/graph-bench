/**
 * How long a send waits with no byte from the API before it ends (plan §3, rule 5): the request's headers, then each
 * chunk of the stream. The API sends `ping` events while it thinks, so a slow real answer is never silent this long;
 * the stand-in's slowest pace (20 s to the first token) passes with room.
 */
export const STREAM_IDLE_LIMIT_MS = 60_000;
