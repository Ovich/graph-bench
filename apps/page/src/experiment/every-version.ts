// Every version an experiment tried, as its list has them: those stopped too early (`gbench try --stop`) stand under their
// numbers among the others, and are in no count.
import type {
	OverviewExperiment,
	OverviewVersion,
} from "@graph-bench/contracts";

const numberOf = ({ name, original }: OverviewVersion): number =>
	original ? 0 : Number(/^v(\d+)$/.exec(name)?.[1] ?? Number.POSITIVE_INFINITY);

/** The original first, then by number. */
export const everyVersionOf = ({
	versions,
	stoppedEarly,
}: Pick<OverviewExperiment, "versions" | "stoppedEarly">): OverviewVersion[] =>
	stoppedEarly?.length
		? [...versions, ...stoppedEarly].sort(
				(one, other) => numberOf(one) - numberOf(other),
			)
		: versions;
