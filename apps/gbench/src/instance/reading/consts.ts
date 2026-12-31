// How much the page is told at once, and how long it waits.

/** How long the first verbs wait on the instance's start attach, so its rows come before theirs (experience-fixes#D16, w3-R18). */
export const START_ATTACH_BOUND_MS = 5_000;

/** The read API's page size (see-graph#D25). */
export const NEWEST_RUNS_SIZE = 20;

/** How often the live feed checks the records for a change (see-graph#D25). */
export const LIVE_CHECK_INTERVAL_MS = 250;
