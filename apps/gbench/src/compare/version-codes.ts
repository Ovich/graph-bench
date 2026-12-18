// One comparison, one code a version (node-replay FIX8, GUI-1): a version's samples are compared only at its current
// commit; a version re-pointed keeps its older samples in the records, never deleted, left out and said. A comparison
// drawn before this rule over samples of two commits of one version is said as a warning, never silently.
import type { ComparisonState } from "@graph-bench/contracts";
import type { ComparisonSetup, Records, SampleRecord } from "../records";
import { Versions } from "../versions";

/** Samples of an older commit of one version, left out of a draw. */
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

/** Each version whose samples in the comparison's pairs span more than one commit (a draw from before FIX8). */
export function mixedCommitsOf(
	records: Pick<Records, "samples">,
	setup: Pick<ComparisonSetup, "a" | "b" | "pairs">,
): NonNullable<ComparisonState["mixedCommits"]> {
	const sides = [
		[setup.a, setup.pairs.map((pair) => pair.a)],
		[setup.b, setup.pairs.map((pair) => pair.b)],
	] as const;
	const commitsBy = new Map<string, Set<string>>();
	for (const [version, ids] of sides) {
		const held = commitsBy.get(version) ?? new Set<string>();
		for (const head of records.samples.headsNamed([...new Set(ids)]))
			held.add(head.commit.slice(0, SHORT));
		commitsBy.set(version, held);
	}
	return [...commitsBy]
		.filter(([, commits]) => commits.size > 1)
		.map(([version, commits]) => ({ version, commits: [...commits].sort() }));
}

/** What the comparison's lines say of its codes: what was left out, and a mix drawn before the rule. */
export function codeLines(state: ComparisonState): string[] {
	return [
		...(state.olderLeftOut ?? []).map(
			(each) =>
				`  ${each.version}: ${each.samples} ${each.samples === 1 ? "sample" : "samples"} of an older commit (${each.commit}) left out`,
		),
		...(state.mixedCommits ?? []).map(
			(each) =>
				`  warning: ${each.version}'s samples here span commits ${each.commits.join(", ")}: two codes under one name; compare again with --again`,
		),
	];
}
