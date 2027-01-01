// The judges' answers read in: what they wrote beside their files, recorded. The machinery's alone (page-apart#D1): a read
// of the page counts what the records hold.
import type { ComparisonRecord, Records } from "../records";
import { answersIn } from "./judge-files";
import { handOutSmaller } from "./partly-read";

/**
 * The answers its judges wrote since the last read, recorded, those read partly handed out again smaller (T49); how many
 * were new or moved.
 */
export function judgesRead(
	records: Pick<Records, "comparisons">,
	comparison: ComparisonRecord,
): number {
	const added = records.comparisons.judged(
		comparison.n,
		comparison.setup.files.flatMap(answersIn),
	);
	return added + handOutSmaller(records, comparison);
}
