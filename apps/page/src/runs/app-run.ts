// An app's own run (app-project#1261): started by the app under the hook, or seeded from a case (T83), as the records'
// `startedBy` says (gbench's APP_STARTED_BY, SEEDED_STARTED_BY). No Agent Server feeds it.
import type { RunSummary } from "@graph-bench/contracts";

const APP_STARTERS: readonly string[] = ["app", "seeded"];

export const isAppStartedRun = (run: Pick<RunSummary, "startedBy">): boolean =>
	APP_STARTERS.includes(run.startedBy);
