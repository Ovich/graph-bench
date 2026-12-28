// The chart down the list of versions: a version against the one its row names, every criterion at once. A square for each one
// that clearly changed, better on the right of the line, worse on its left; a dot on the line where none did.
import type { OverviewVerdict } from "@graph-bench/contracts";
import { Explained } from "../lib/explained";
import { FactsTip } from "../lib/facts-tip";
import { identifierOf } from "./criterion-name";
import { overallOf, toldOf } from "./verdict-figures";
import "./version-chart.css";

const HOW_READ = (
	<FactsTip
		component="VersionChartTip"
		title="How the chart is read"
		facts={[
			{
				name: "a square",
				says: "a criterion that clearly changed: better on the right, worse on the left",
			},
			{ name: "a dot", says: "no criterion clearly changed" },
			{
				name: "against",
				says: "the version its row names, both judged on the same criteria. Squares of two rows don't add up",
			},
		]}
	/>
);

/** Over the chart: its two sides. */
export const ChartHead = () => (
	<Explained className="chart-scale" says={HOW_READ}>
		<span>worse</span> <span>better</span>
	</Explained>
);

const Squares = (props: {
	of: "better" | "worse";
	verdicts: readonly OverviewVerdict[];
}) => (
	<span className={props.of}>
		{props.verdicts.map((verdict) => (
			<i
				key={verdict.reading}
				title={`${toldOf(verdict)}${verdict.guardrail ? " It must not get worse." : ""}`}
			/>
		))}
	</span>
);

const namesOf = (verdicts: readonly OverviewVerdict[]) =>
	verdicts.map(({ reading }) => identifierOf(reading)).join(", ");

/** A version's row of the chart; the line alone before it has a result. */
export function OnChart(props: { verdicts: readonly OverviewVerdict[] }) {
	const overall = overallOf(props.verdicts);
	if (!overall) return <span className="version-chart" />;
	const { better, worse } = overall;
	const told = [
		better.length ? `better: ${namesOf(better)}` : "",
		worse.length ? `worse: ${namesOf(worse)}` : "",
	].filter(Boolean);
	return (
		<span
			className="version-chart"
			role="img"
			aria-label={told.join("; ") || "no criterion clearly changed"}
		>
			<Squares of="worse" verdicts={worse} />
			<Squares of="better" verdicts={better} />
			{!told.length && <b />}
		</span>
	);
}
