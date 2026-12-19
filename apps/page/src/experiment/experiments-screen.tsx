// The Experiments screen (node-replay build 4): read-only; its places are read by experiment-places.ts. The overview at
// no place and the start wizard at `exp:<n>/wizard` or `wizard:` (T10); a comparison's detail and its pair (T11); the
// Calibration screen, the one place the person writes (node-replay#D14), at `exp:<n>/calibration`.
import { calibrationAddressOf } from "./calibration-address";
import { CalibrationScreen } from "./calibration-screen";
import { ComparisonScreen } from "./comparison-detail";
import { experimentsPlaceOf } from "./experiment-places";
import { ExperimentsOverviewScreen } from "./experiments-overview";
import { StartWizardScreen } from "./start-wizard";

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
	if (place.screen === "wizard")
		return (
			<StartWizardScreen
				{...(place.experiment === undefined
					? {}
					: { experiment: place.experiment })}
				rubric={place.rubric}
				liveSeq={props.liveSeq}
				onLab={props.onLab}
			/>
		);
	return (
		<ExperimentsOverviewScreen liveSeq={props.liveSeq} onLab={props.onLab} />
	);
}
