// The page's read of the experiments, on the records as they stand. Each is worked out again only when what it is read
// from moved (experiment/reading/experiments-kept.ts; AGENTS.md rule 0f: a page open never slows a command).
import type {
	ExperimentsOverview,
	OverviewExperiment,
} from "@graph-bench/contracts";
import { Overview } from "../experiment";
import type { Records } from "../records";

/** `GET /api/experiments`: each as its list draws it (page-apart#D5). */
export function experimentsListedResponse(records: Records): Response {
	const setups = Overview.setupsOf(records);
	return Response.json({
		experiments: Overview.listed(records),
		...(setups.length ? { setups } : {}),
	} satisfies ExperimentsOverview);
}

/** `GET /api/experiments/:n`: one whole, its versions in its own numbering (T16). */
export function experimentShownResponse(records: Records, n: string): Response {
	const shown = Overview.shown(records, Number(n));
	return shown
		? Response.json(shown satisfies OverviewExperiment)
		: new Response(`no experiment ${n}`, { status: 404 });
}
