// The Experiments screen while its overview and detail are rebuilt (node-replay build 4): read-only, and the one place
// the person writes, the Calibration screen of an experiment (node-replay#D14), at `exp:<n>/calibration`.
import {
	calibrationAddressOf,
	calibrationPlaceOf,
} from "./calibration-address";
import { CalibrationScreen } from "./calibration-screen";

export function ExperimentsScreen(props: {
	/** The screen's address: `""`, a lab's name, or a calibration's. */
	lab: string;
	liveSeq: number;
	onLab: (lab: string) => void;
}) {
	const calibration = calibrationPlaceOf(props.lab);
	if (calibration)
		return (
			<CalibrationScreen
				place={calibration}
				liveSeq={props.liveSeq}
				onPlace={(place) =>
					props.onLab(place ? calibrationAddressOf(place) : "")
				}
			/>
		);
	return (
		<div
			className="empty"
			data-testid="experiments-screen"
			data-component="experiments-screen"
		>
			No experiments yet.
		</div>
	);
}
