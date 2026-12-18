// What the Experiments screen shows at its place (node-replay T11): the experiments (overview, calibration, a comparison)
// are experiment/'s; a sample's run is runs/'s, the call labs lab/'s. The frame composes them; none imports another.
import {
	ExperimentsScreen,
	experimentsPlaceOf,
	LABS_ADDRESS,
} from "../experiment";
import { CallLabScreen } from "../lab";
import { SampleRunScreen } from "../runs";

/** Whether the place is the call labs, listed or one: the rail lights its entry. */
export function isCallLabsAddress(address: string | undefined): boolean {
	if (address === undefined) return false;
	const { screen } = experimentsPlaceOf(address);
	return screen === "labs" || screen === "lab";
}

export function ExperimentsPane(props: {
	/** The screen's address, as the page carries it in its `lab` field. */
	address: string;
	liveSeq: number;
	onAddress: (address: string) => void;
}) {
	const place = experimentsPlaceOf(props.address);
	if (place.screen === "sample") return <SampleRunScreen id={place.id} />;
	if (place.screen === "labs" || place.screen === "lab")
		return (
			<CallLabScreen
				name={place.screen === "lab" ? place.name : undefined}
				liveSeq={props.liveSeq}
				onLab={props.onAddress}
				onList={() => props.onAddress(LABS_ADDRESS)}
			/>
		);
	return (
		<ExperimentsScreen
			lab={props.address}
			liveSeq={props.liveSeq}
			onLab={props.onAddress}
		/>
	);
}
