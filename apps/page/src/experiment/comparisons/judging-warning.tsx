// While a human judges, the same answers can still be read elsewhere, beside their version's name: said where they stand.
import type { ExperimentComparisons, VersionKey } from "@graph-bench/contracts";
import { isBeingJudgedByHuman } from "./blind-judging";

/** `versions`: whose answers stand here; warned of when they judge a comparison of all of them. */
export function JudgingWarning(props: {
	held: ExperimentComparisons;
	versions: VersionKey[];
}) {
	const { held, versions } = props;
	const isJudged = held.comparisons.some(
		(each) =>
			isBeingJudgedByHuman(each) &&
			versions.every((key) => key === each.a || key === each.b),
	);
	if (!isJudged) return null;
	return (
		<p className="cp-differ" data-testid="judging-its-answers">
			{versions.length > 1
				? "you are judging answers of these two versions: reading them here gives the sides away"
				: "you are judging answers of this version: reading them here gives the side away"}
		</p>
	);
}
