// While the person labels calibration pairs, the baseline's samples can still be read elsewhere, with what the judges
// picked on them: said where they stand (criterion-verdicts#D4, D6).
import type { ExperimentComparisons, VersionKey } from "@graph-bench/contracts";

const BASELINE: VersionKey = "original";

/** `versions`: whose answers stand here; warned of when one is the baseline the person labels. */
export function CalibrationWarning(props: {
	held: ExperimentComparisons;
	versions: VersionKey[];
}) {
	const { held, versions } = props;
	if (held.calibration?.state !== "labelling" || !versions.includes(BASELINE))
		return null;
	return (
		<p className="cp-differ" data-testid="calibrating-on-its-samples">
			you are labelling calibration pairs of the baseline: what the judges
			picked here gives them away
		</p>
	);
}
