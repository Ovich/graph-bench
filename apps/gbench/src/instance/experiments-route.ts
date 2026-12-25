// The page's read of the experiments, on the records as they stand. The overview is worked out
// once per change and kept (AGENTS.md rule 0f: a page open never slows a command).
import type { ExperimentsOverview } from "@graph-bench/contracts";
import { Experiment, type ExperimentShown, Overview } from "../experiment";
import type { Records } from "../records";

/** The experiments as last worked out, and the mark of their own tables they were worked out at (G-2). */
let keptExperiments:
	| { mark: string; experiments: ExperimentShown[] }
	| undefined;

/**
 * `GET /api/experiments`: `ExperimentsOverview`. The experiments worked out again only when their own tables moved or a
 * line's work did (G-2: a recording's writes never); their conversations, which a recording moves, and the setups read apart.
 */
export function experimentsOverviewResponse(records: Records): Response {
	const mark = Overview.experimentsMarkOf(records);
	if (keptExperiments?.mark !== mark)
		keptExperiments = {
			mark,
			experiments: inOwnNumbers(records, Overview.experimentsOf(records)),
		};
	const setups = Overview.setupsOf(records);
	return Response.json({
		experiments: Overview.withCases(records, keptExperiments.experiments),
		...(setups.length ? { setups } : {}),
	} satisfies ExperimentsOverview);
}

/** Those read before, an ended experiment's being the same one at each read. */
const numbered = new WeakMap<ExperimentShown, ExperimentShown>();

/** Each experiment with its versions in its own numbering (T16). */
const inOwnNumbers = (
	records: Records,
	experiments: readonly ExperimentShown[],
): ExperimentShown[] =>
	experiments.map((each) => {
		const known = numbered.get(each);
		if (known) return known;
		const its: ExperimentShown = JSON.parse(
			Experiment.versionNumbers(records, each.n).shown(JSON.stringify(each)),
		);
		numbered.set(each, its);
		return its;
	});
