// What the Experiments screen shows at its place (node-replay T11): the experiments (overview, calibration, a comparison)
// are experiment/'s; a replay is the Runs page's to show, the call labs lab/'s. The frame composes them; none imports another.
import type { InstanceState } from "@graph-bench/contracts";
import {
	ExperimentsInstance,
	ExperimentsScreen,
	experimentsPlaceOf,
	LABS_ADDRESS,
} from "../experiment";
import { CallLabScreen } from "../lab";
import { OpenedReplay } from "./opened-replay";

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
	/** A call or a replay named by its page address. */
	onLink: (address: string) => void;
	/** A replay found: shown as a run is. */
	onReplay: (run: { graphId: string; name: string }) => void;
	/** The instance's state: the spend and the versions' servers the experiment's parts show. */
	instance: InstanceState | null;
}) {
	const place = experimentsPlaceOf(props.address);
	if (place.screen === "sample")
		return <OpenedReplay id={place.id} onRun={props.onReplay} />;
	if (place.screen === "labs" || place.screen === "lab")
		return (
			<CallLabScreen
				name={place.screen === "lab" ? place.name : undefined}
				liveSeq={props.liveSeq}
				onLab={props.onAddress}
				onList={() => props.onAddress(LABS_ADDRESS)}
				onLink={props.onLink}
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
