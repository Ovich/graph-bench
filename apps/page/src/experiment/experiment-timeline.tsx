// An experiment's comparisons over time (prototype `xh-tl`): a dot each, oldest left, red where a guardrail broke, ◆ where
// a keep was decided, ringed where it is the comparison shown. Agreed with w1 (#33060): mounted in the comparison
// detail's ExperimentHeader. It reads the overview (worked out once per records change on the instance).
import type {
	ExperimentState,
	ExperimentsOverview,
	OverviewComparison,
} from "@graph-bench/contracts";
import { useReadJson } from "../lib/use-read-json";
import { clockOf, dayOf } from "./overview-figures";
import "./experiments-overview.css";

export const OVERVIEW_PATH = "/api/experiments";

/** Each comparison's place on the line, in percent: oldest at 4, newest at 96; one alone in the middle. */
export function timelinePlacesOf(
	comparisons: OverviewComparison[],
): { comparison: OverviewComparison; left: number }[] {
	const times = comparisons.map((each) => Date.parse(each.at));
	const from = Math.min(...times);
	const to = Math.max(...times);
	return comparisons.map((comparison) => ({
		comparison,
		left:
			to > from
				? ((Date.parse(comparison.at) - from) / (to - from)) * 92 + 4
				: 50,
	}));
}

export function TimelineDots(props: {
	comparisons: OverviewComparison[];
	comparison?: number;
}) {
	return (
		<div
			className="xo-tl xo-xh-tl"
			title="comparisons over time · ◆ kept"
			data-component="ExperimentTimeline"
		>
			<span className="xo-tl-line" />
			{timelinePlacesOf(props.comparisons).map(({ comparison, left }) => (
				<i
					key={comparison.n}
					style={{ left: `${left.toFixed(1)}%` }}
					className={[
						comparison.verdicts.some((each) => each.guardrail === "breached")
							? "breach"
							: comparison.verdicts.length
								? "held"
								: "",
						comparison.n === props.comparison ? "on" : "",
						comparison.kept ? "kept" : "",
					]
						.filter(Boolean)
						.join(" ")}
					title={`compare:${comparison.n} · ${dayOf(comparison.at)} ${clockOf(comparison.at)}${comparison.kept ? " · kept" : ""}`}
				/>
			))}
		</div>
	);
}

export function ExperimentTimeline(props: {
	experiment: ExperimentState;
	comparison?: number;
	/** Read again at each live seq; once when absent. */
	liveSeq?: number;
}) {
	const reading = useReadJson<ExperimentsOverview>(
		OVERVIEW_PATH,
		props.liveSeq ?? 0,
	);
	const overview = reading && "value" in reading ? reading.value : undefined;
	const comparisons =
		overview?.nodes
			.flatMap((node) => node.experiments)
			.find((each) => each.n === props.experiment.n)?.comparisons ?? [];
	if (!comparisons.length) return null;
	return (
		<TimelineDots comparisons={comparisons} comparison={props.comparison} />
	);
}
