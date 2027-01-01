// What a `try` looks at and says of the cases it asks for, before any replay is sent: for the tests, without a version.
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { casesChecked } from "./cases-checked";
import { casesThere } from "./reading/cases-listed";

/** Every case there is of the running experiment, checked: the lines said, or the refusal thrown. */
export function everyCaseChecked(context: VerbContext<Records>): string[] {
	const experiment = context.records.experiments.running() as ExperimentRecord;
	const notes: string[] = [];
	const noted = { ...context, notes };
	casesChecked(
		noted,
		experiment,
		casesThere(context.records, experiment).order,
	);
	return notes;
}
