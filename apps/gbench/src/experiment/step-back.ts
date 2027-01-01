// Said once an experiment, when its second version is judged: the questions, written before any answer was, are checked.
import { gbenchLine } from "../lib/command-lines";
import type { ExperimentRecord, Records } from "../records";
import { judgedOnOf, originalIn } from "./reading/experiment-state";
import type { VersionVerdict } from "./verdict";

export function stepBackText(
	records: Records,
	experiment: ExperimentRecord,
	{ version, lost }: Pick<VersionVerdict, "version" | "lost">,
): string | undefined {
	const original = originalIn(records, experiment);
	const judged = experiment.setup.versions.filter(
		(name) =>
			name !== original && judgedOnOf(records, experiment, name) !== undefined,
	);
	if (judged.length !== 2 || judged.at(-1) !== version) return undefined;
	const [most] = lost;
	const reasons = gbenchLine(
		"show",
		most ? `${version}/${most.case}` : version,
	);
	return `two versions are judged: before the next one, check the questions. Read five pairs and choose before you look at what the judges chose, then their reasons (${reasons}). A question changed is judged again on the replays kept: nothing is sent`;
}
