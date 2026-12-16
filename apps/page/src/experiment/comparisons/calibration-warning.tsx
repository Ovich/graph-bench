// While a human judges, the same answers can still be read elsewhere, beside their version's name: said where they stand.
import type { ExperimentComparisons, VersionKey } from "@graph-bench/contracts";
import { isCalibrating } from "./calibration";

/** `versions`: whose answers stand here; warned of when they judge a comparison of all of them. */
export function CalibrationWarning(props: {
	held: ExperimentComparisons;
	versions: VersionKey[];
}) {
	const { held, versions } = props;
	const isJudged = held.comparisons.some(
		(each) =>
			isCalibrating(each) &&
			versions.every((key) => key === each.a || key === each.b),
	);
	if (!isJudged) return null;
	return (
		<p className="cp-differ" data-testid="calibrating-on-its-samples">
			{versions.length > 1
				? "you are correcting the judges on samples of these two versions: reading them here gives the sides away"
				: "you are correcting the judges on samples of this version: reading them here gives the side away"}
		</p>
	);
}
