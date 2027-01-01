// Every place of the Experiments screen, read from the address the page carries in its `lab` field: every experiment, one
// of them down to a pair, its labels, a sample's run, the call labs and one lab. The only place the
// page reads or writes these text forms; an address with `:` or `/` is never a lab's name, which has neither.
import {
	type CalibrationPlace,
	calibrationPlaceOf,
} from "./calibration-address";

/** An experiment; a version of it, as a comparison reads it against another or by itself before any is; one pair, or
 * one case by its name (F21). */
export interface ExperimentPlace {
	experiment: number;
	comparison?: number;
	/** Replayed and not judged: there is no comparison to name. */
	version?: string;
	/** Of that version, its final check. */
	isConfirming?: true;
	pair?: string;
	caseName?: string;
}

/** What the last panel is opened on: a pair, or a case. */
export const caseOpenIn = ({
	pair,
	caseName,
}: Pick<ExperimentPlace, "pair" | "caseName">): string | undefined =>
	pair ?? caseName;

/** What is open of an experiment: a comparison, or a version no judge was asked about. */
export const openedIn = ({
	comparison,
	version,
	isConfirming,
}: Pick<ExperimentPlace, "comparison" | "version" | "isConfirming">):
	| string
	| undefined =>
	comparison !== undefined
		? `compare:${comparison}`
		: version && isConfirming
			? `${version}/confirmation`
			: version;

export type ExperimentsPlace =
	| { screen: "overview" }
	| ({ screen: "experiment" } & ExperimentPlace)
	| { screen: "calibration"; calibration: CalibrationPlace }
	| { screen: "sample"; id: string }
	| { screen: "labs" }
	| { screen: "lab"; name: string };

/** Every experiment as its list draws it; one of them, whole. */
export const LISTED_PATH = "/api/experiments-listed";
export const experimentPathOf = (n: number): string => `/api/experiments/${n}`;

/** The call labs, listed (the scratch pad, node-replay#D8). */
export const LABS_ADDRESS = "labs:";

/** Addresses kept from pages there are no more: what an experiment was made of, now on its own; a draft, now its line in
 * the list (runs-cases-waves#D24). */
const SETUP_BEFORE = /^exp:(\d+)\/setup(?:\/rubric:\d+)?$/;
const DRAFT_BEFORE = /^setup:./;

const EXPERIMENT =
	/^exp:(\d+)(?:\/(?:compare:(\d+)|([^/:]+?)(\/confirmation)?)(?:\/(?:(p\d+)|([^/]+)))?)?$/;
/** A sample's id: `exp:<n>/<case>/<version>/<k>`. */
const SAMPLE = /^exp:\d+\/[^/]+\/[^/]+\/\d+$/;

/** `exp:<n>[/compare:<m>[/<pair>]]`, as the bench prints them; `exp:<n>/<version>[/confirmation][/<pair>]` before its judges; a case's own,
 * its name where the pair's is, `exp:<n>/original/<case>`. */
export const experimentAddressOf = (place: ExperimentPlace): string => {
	const opened = openedIn(place);
	const caseOpen = caseOpenIn(place);
	return [
		`exp:${place.experiment}`,
		...(opened === undefined ? [] : [opened]),
		...(opened !== undefined && caseOpen ? [caseOpen] : []),
	].join("/");
};

export function experimentsPlaceOf(address: string): ExperimentsPlace {
	if (!address || DRAFT_BEFORE.test(address)) return { screen: "overview" };
	if (address === LABS_ADDRESS) return { screen: "labs" };
	const [, setupOf] = SETUP_BEFORE.exec(address) ?? [];
	if (setupOf) return { screen: "experiment", experiment: Number(setupOf) };
	const calibration = calibrationPlaceOf(address);
	if (calibration) return { screen: "calibration", calibration };
	const [, experiment, comparison, version, confirming, pair, caseName] =
		EXPERIMENT.exec(address) ?? [];
	if (experiment)
		return {
			screen: "experiment",
			experiment: Number(experiment),
			...(comparison ? { comparison: Number(comparison) } : {}),
			...(version ? { version } : {}),
			...(confirming ? { isConfirming: true as const } : {}),
			...(pair ? { pair } : {}),
			...(caseName ? { caseName } : {}),
		};
	if (SAMPLE.test(address)) return { screen: "sample", id: address };
	return { screen: "lab", name: address };
}

/** An address the hash keeps as it is: every one but the overview's own, which is none, and a lab's, which has its form. */
export const isExperimentsAddress = (address: string): boolean =>
	address !== "" && experimentsPlaceOf(address).screen !== "lab";
