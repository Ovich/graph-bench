// Which comparisons a version is judged in, decided here alone: against the original, and against the version it was
// built on when the experiment holds it; on a confirming set, against the original alone. Start, try, finish, the verdict
// and the overview read it from here.
import type { ComparisonSetup, ExperimentRecord } from "../records";
import { Versions, type VersionsAt } from "../versions";
import { originalIn } from "./experiment-state";
import type { Compared } from "./scored";

/** The version another was built on, as git shows it, when the experiment holds it. */
export function parentIn(
	at: VersionsAt,
	{ setup }: ExperimentRecord,
	version: string,
): string | undefined {
	const parent = Versions.parentOf(at, version, setup.original);
	return parent && parent !== version && setup.versions.includes(parent)
		? parent
		: undefined;
}

/** The original against itself: the spread a version's result is held to, judged with the line that asks it. */
export const isSelfCheck = ({ a, b }: Pick<Compared, "a" | "b">): boolean =>
	a === b;

/**
 * The comparisons a version is judged in: the original against it, then the version it was built on against it; on a
 * confirming `set` (a confirmation, test or fresh), the original's alone. `withSelfCheck`: the original against itself
 * first, as start asks it once for every version it judges.
 */
export function judgedPairsOf(
	at: VersionsAt,
	experiment: ExperimentRecord,
	version: string,
	{
		set,
		withSelfCheck,
	}: { set?: ComparisonSetup["set"]; withSelfCheck?: boolean } = {},
): Compared[] {
	const original = originalIn(at.records, experiment);
	const parent = set ? undefined : parentIn(at, experiment, version);
	return [
		...(withSelfCheck ? [{ a: original, b: original }] : []),
		{ a: original, b: version, ...(set ? { set } : {}) },
		...(parent ? [{ a: parent, b: version }] : []),
	];
}
