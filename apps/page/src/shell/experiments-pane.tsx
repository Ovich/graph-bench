// What the Experiments screen shows at its place (node-replay T11): the experiments (overview, calibration, a comparison)
// are experiment/'s; a sample's run is runs/'s, the call labs lab/'s. The frame composes them; none imports another.
import type { InstanceState } from "@graph-bench/contracts";
import {
	ExperimentsInstance,
	ExperimentsScreen,
	experimentsPlaceOf,
	LABS_ADDRESS,
} from "../experiment";
import { CallLabScreen } from "../lab";
import { SampleRunScreen } from "../runs";

/** Whether the place is the open draft's start wizard: the rail lights New experiment. A started experiment's setup is
 *  one of the experiments, never a new one (GP1 GUI-14). */
export function isNewExperimentAddress(
	address: string | undefined,
	draft: number | undefined,
): boolean {
	if (address === undefined) return false;
	const place = experimentsPlaceOf(address);
	if (place.screen !== "wizard") return false;
	return place.experiment === undefined || place.experiment === draft;
}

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
	/** The instance's state: the spend and the versions' servers the experiment's parts show. */
	instance: InstanceState | null;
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
		<ExperimentsInstance.Provider value={props.instance}>
			<ExperimentsScreen
				lab={props.address}
				liveSeq={props.liveSeq}
				onLab={props.onAddress}
			/>
		</ExperimentsInstance.Provider>
	);
}
