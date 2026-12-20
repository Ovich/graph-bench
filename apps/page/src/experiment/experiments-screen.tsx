// The Experiments screen: read-only but for the labels; its places are read by experiment-places.ts. Every experiment at no
// place; one in its panels at `exp:<n>` and below; what one is made of at `exp:<n>/setup`; the Calibration screen, the one
// place the person writes (node-replay#D14), at `exp:<n>/calibration`.
import type {
	ComparisonDetail,
	ExperimentsOverview,
} from "@graph-bench/contracts";
import { isNotThere, ReadProblem } from "../lib/read-problem";
import { useRetriedRead } from "../lib/use-read-json";
import { calibrationAddressOf } from "./calibration-address";
import { CalibrationScreen } from "./calibration-screen";
import { ExperimentPage } from "./experiment-page";
import {
	type ExperimentPlace,
	experimentAddressOf,
	experimentsPlaceOf,
} from "./experiment-places";
import { ExperimentSetupScreen } from "./experiment-setup";
import { useExperimentsInstance } from "./instance-context";
import { ProjectList } from "./project-list";
import "./experiment-page.css";

interface ScreenProps {
	/** The screen's address: `""`, an experiment's, its setup's, its labels'. */
	lab: string;
	liveSeq: number;
	onLab: (lab: string) => void;
}

export function ExperimentsScreen(props: ScreenProps) {
	const place = experimentsPlaceOf(props.lab);
	if (place.screen === "calibration")
		return (
			<CalibrationScreen
				place={place.calibration}
				liveSeq={props.liveSeq}
				onPlace={(calibration) =>
					props.onLab(
						calibration
							? calibrationAddressOf(calibration)
							: experimentAddressOf(place.calibration),
					)
				}
			/>
		);
	if (place.screen === "setup")
		return (
			<ExperimentSetupScreen
				experiment={place.experiment}
				rubric={place.rubric}
				isAtQuestions={place.isAtQuestions}
				liveSeq={props.liveSeq}
				onAddress={props.onLab}
			/>
		);
	if (place.screen === "comparison")
		return <ComparisonScreen {...props} place={place} />;
	return (
		<OverviewScreen
			{...props}
			{...(place.screen === "experiment" ? { place } : {})}
		/>
	);
}

/** A comparison named by its number alone, in the experiment it says it is of. */
function ComparisonScreen({
	place: { comparison, pair },
	...props
}: ScreenProps & { place: { comparison: number; pair?: string } }) {
	const { reading, retry } = useRetriedRead<ComparisonDetail>(
		`/api/comparisons/${comparison}`,
		props.liveSeq,
	);
	if (!reading)
		return <p className="xp xp-note">Reading compare:{comparison}…</p>;
	if ("value" in reading)
		return (
			<OverviewScreen
				{...props}
				place={{
					experiment: reading.value.experiment.n,
					comparison,
					...(pair ? { pair } : {}),
				}}
			/>
		);
	return isNotThere(reading.problem) ? (
		<p className="xp xp-note" data-testid="comparison-missing">
			No comparison {comparison}.
		</p>
	) : (
		<ReadProblem
			testId="comparison-problem"
			what={`compare:${comparison}`}
			problem={reading.problem}
			onRetry={retry}
		/>
	);
}

/** Every experiment, or the one opened: both read from the one overview, so one opens at once. */
function OverviewScreen(props: ScreenProps & { place?: ExperimentPlace }) {
	const { place, onLab } = props;
	const { reading, retry } = useRetriedRead<ExperimentsOverview>(
		"/api/experiments",
		props.liveSeq,
	);
	if (!reading)
		return (
			<p className="xp xp-note" data-testid="overview-loading">
				Reading the experiments…
			</p>
		);
	if ("problem" in reading)
		return (
			<ReadProblem
				testId="overview-problem"
				what="The experiments"
				problem={reading.problem}
				onRetry={retry}
			/>
		);
	if (!place) return <Experiments overview={reading.value} onLab={onLab} />;
	const { experiments } = reading.value;
	// a comparison says whose it is, whatever experiment its address names
	const experiment =
		experiments.find(({ comparisons }) =>
			comparisons.some(({ n }) => n === place.comparison),
		) ?? experiments.find(({ n }) => n === place.experiment);
	return experiment ? (
		<ExperimentPage
			key={experiment.n}
			experiment={experiment}
			place={place}
			liveSeq={props.liveSeq}
			onAddress={onLab}
		/>
	) : (
		<p className="xp xp-note" data-testid="experiment-missing">
			No experiment {place.experiment}.
		</p>
	);
}

export function Experiments(props: {
	overview: ExperimentsOverview;
	onLab: (address: string) => void;
}) {
	const { experiments } = props.overview;
	const instance = useExperimentsInstance();
	const spending = instance?.spending;
	if (!experiments.length)
		return (
			<div className="xp xp-empty" data-testid="overview-empty">
				<b>No experiments yet</b>
				<span className="xp-faint">
					Tell your agent what you want to see get better.
				</span>
			</div>
		);
	return (
		<div className="xp xp-list" data-testid="experiments-screen">
			<ProjectList
				projects={[
					{
						key: "",
						name: instance?.project.name ?? "",
						...(spending
							? {
									budget: {
										spent: spending.spent.total,
										dollars: spending.cap.dollars,
									},
								}
							: {}),
						experiments,
					},
				]}
				rowOf={(_, experiment) => ({
					onOpen: () => props.onLab(experimentAddressOf({ experiment })),
				})}
			/>
		</div>
	);
}
