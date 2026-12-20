// One comparison, one code a version: its samples are compared only at the commit it has now. The original can have moved:
// an experiment started again, after another pinned it at a later commit, still holds samples of the earlier one. They stay
// in the records, left out and said.
import type { ComparisonState } from "@graph-bench/contracts";
import type { Records, SampleRecord } from "../records";
import { Versions } from "../versions";

/** Samples of an earlier commit of one version, left out of a draw. */
export type OlderCode = NonNullable<ComparisonState["olderLeftOut"]>[number];

const SHORT = 7;

/** The version's samples at its current commit, and per older commit how many were left out. */
export function samplesAtCurrentCode(
	records: Pick<Records, "versions">,
	version: string,
	samples: readonly SampleRecord[],
): { current: SampleRecord[]; older: OlderCode[] } {
	const commit = records.versions.get(version)?.commit;
	if (!commit) return { current: [...samples], older: [] };
	const current = samples.filter((each) =>
		Versions.isSameCommit(each.commit, commit),
	);
	const older = Map.groupBy(
		samples.filter((each) => !Versions.isSameCommit(each.commit, commit)),
		(each) => each.commit.slice(0, SHORT),
	);
	return {
		current,
		older: [...older].map(([olderCommit, held]) => ({
			version,
			commit: olderCommit,
			samples: held.length,
		})),
	};
}

/** What the comparison's lines say of the samples left out. */
export const codeLines = ({ olderLeftOut = [] }: ComparisonState): string[] =>
	olderLeftOut.map(
		(each) =>
			`  ${each.version}: ${each.samples} ${each.samples === 1 ? "sample" : "samples"} of an older commit (${each.commit}) left out`,
	);
