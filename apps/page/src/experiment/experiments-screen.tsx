// The Experiments screen (node-replay build 4): read-only; its places are read by experiment-places.ts. The overview at
// no place; what an experiment is made of at `exp:<n>/setup`; a comparison's detail and its pair (T11); the
// Calibration screen, the one place the person writes (node-replay#D14), at `exp:<n>/calibration`.
import { calibrationAddressOf } from "./calibration-address";
import { CalibrationScreen } from "./calibration-screen";
import { ComparisonScreen } from "./comparison-detail";
import { experimentsPlaceOf } from "./experiment-places";
import { ExperimentSetupScreen } from "./experiment-setup";
import { ExperimentsOverviewScreen } from "./experiments-overview";

export function ExperimentsScreen(props: {
	/** The screen's address: `""`, a calibration's, a comparison's. */
	lab: string;
	liveSeq: number;
	onLab: (lab: string) => void;
}) {
	const place = experimentsPlaceOf(props.lab);
	if (place.screen === "calibration")
		return (
			<CalibrationScreen
				place={place.calibration}
				liveSeq={props.liveSeq}
				onPlace={(calibration) =>
					props.onLab(calibration ? calibrationAddressOf(calibration) : "")
				}
			/>
		);
	if (place.screen === "comparison")
		return (
			<ComparisonScreen
				experiment={place.experiment}
				comparison={place.comparison}
				pair={place.pair}
				liveSeq={props.liveSeq}
				onLab={props.onLab}
			/>
		);
	if (place.screen === "setup")
		return (
			<ExperimentSetupScreen
				experiment={place.experiment}
				rubric={place.rubric}
				liveSeq={props.liveSeq}
			/>
		);
	return (
		<ExperimentsOverviewScreen liveSeq={props.liveSeq} onLab={props.onLab} />
	);
}
