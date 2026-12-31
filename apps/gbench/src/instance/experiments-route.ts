// The page's read of the experiments, on the records as they stand. Each is worked out again only when what it is read
// from moved (experiment/experiments-kept.ts; AGENTS.md rule 0f: a page open never slows a command).
import type { ExperimentsOverview } from "@graph-bench/contracts";
import { Overview } from "../experiment";
import type { Records } from "../records";

/** `GET /api/experiments`: `ExperimentsOverview`, each experiment's versions in its own numbering (T16). */
export const experimentsOverviewResponse = (records: Records): Response =>
	Response.json(Overview.inOwnNumbers(records) satisfies ExperimentsOverview);
