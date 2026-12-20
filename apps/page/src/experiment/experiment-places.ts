// Every place of the Experiments screen, read from the address the page carries in its `lab` field: every experiment, one
// of them down to a pair, what it is made of, its labels, a sample's run, the call labs and one lab. The only place the
// page reads or writes these text forms; an address with `:` or `/` is never a lab's name, which has neither.
import {
	type CalibrationPlace,
	calibrationPlaceOf,
} from "./calibration-address";

/** An experiment; a version of it, as a comparison reads it against another or by itself before any is; one pair. */
export interface ExperimentPlace {
	experiment: number;
	comparison?: number;
	/** Replayed and not judged: there is no comparison to name. */
	version?: string;
	pair?: string;
}

/** What is open of an experiment: a comparison, or a version no judge was asked about. */
export const openedIn = ({
	comparison,
	version,
}: Pick<ExperimentPlace, "comparison" | "version">): string | undefined =>
	comparison === undefined ? version : `compare:${comparison}`;

export type ExperimentsPlace =
	| { screen: "overview" }
	| ({ screen: "experiment" } & ExperimentPlace)
	/** A comparison by its number alone, as `gbench show` names it: its experiment is found. */
	| { screen: "comparison"; comparison: number; pair?: string }
	/** What an experiment is made of, at its questions when they are what is asked for. */
	| {
			screen: "setup";
			experiment: number;
			rubric?: number;
			isAtQuestions?: true;
	  }
	| { screen: "calibration"; calibration: CalibrationPlace }
	| { screen: "sample"; id: string }
	| { screen: "labs" }
	| { screen: "lab"; name: string };

/** The overview's read. */
export const OVERVIEW_PATH = "/api/experiments";

/** The call labs, listed (the scratch pad, node-replay#D8). */
export const LABS_ADDRESS = "labs:";

const SETUP = /^exp:(\d+)\/setup(?:\/rubric:(\d+))?$/;
/** Where an experiment's questions were agreed in older builds: they are read where it says what it is made of. */
const WIZARD = /^exp:(\d+)\/wizard(?:\/.*)?$/;
const COMPARISON = /^compare:(\d+)(?:\/(p\d+))?$/;

/** `exp:<n>/setup[/rubric:<k>]`: what experiment `n` is made of, at one set of its questions when named. */
export const setupAddressOf = (experiment: number, rubric?: number): string =>
	`exp:${experiment}/setup${rubric ? `/rubric:${rubric}` : ""}`;

const EXPERIMENT = /^exp:(\d+)(?:\/(?:compare:(\d+)|([^/:]+))(?:\/(p\d+))?)?$/;
/** A sample's id: `exp:<n>/<case>/<version>/<k>` or `scratch/<case>/<version>/<k>`. */
const SAMPLE = /^(?:exp:\d+|scratch)\/[^/]+\/[^/]+\/\d+$/;

/** `exp:<n>[/compare:<m>[/<pair>]]`, as the bench prints them; `exp:<n>/<version>[/<pair>]` before its judges. */
export const experimentAddressOf = (place: ExperimentPlace): string => {
	const opened = openedIn(place);
	return [
		`exp:${place.experiment}`,
		...(opened === undefined ? [] : [opened]),
		...(opened !== undefined && place.pair ? [place.pair] : []),
	].join("/");
};

export function experimentsPlaceOf(address: string): ExperimentsPlace {
	if (!address) return { screen: "overview" };
	if (address === LABS_ADDRESS) return { screen: "labs" };
	const [, setupOf, rubric] = SETUP.exec(address) ?? [];
	if (setupOf)
		return {
			screen: "setup",
			experiment: Number(setupOf),
			...(rubric ? { rubric: Number(rubric) } : {}),
		};
	const [, agreedIn] = WIZARD.exec(address) ?? [];
	if (agreedIn)
		return {
			screen: "setup",
			experiment: Number(agreedIn),
			isAtQuestions: true,
		};
	const [, alone, pairOfIt] = COMPARISON.exec(address) ?? [];
	if (alone)
		return {
			screen: "comparison",
			comparison: Number(alone),
			...(pairOfIt ? { pair: pairOfIt } : {}),
		};
	const calibration = calibrationPlaceOf(address);
	if (calibration) return { screen: "calibration", calibration };
	const [, experiment, comparison, version, pair] =
		EXPERIMENT.exec(address) ?? [];
	if (experiment)
		return {
			screen: "experiment",
			experiment: Number(experiment),
			...(comparison ? { comparison: Number(comparison) } : {}),
			...(version ? { version } : {}),
			...(pair ? { pair } : {}),
		};
	if (SAMPLE.test(address)) return { screen: "sample", id: address };
	return { screen: "lab", name: address };
}

/** An address the hash keeps as it is: every place but the overview and a lab, which have their own forms. */
export const isExperimentsAddress = (address: string): boolean => {
	const { screen } = experimentsPlaceOf(address);
	return screen !== "overview" && screen !== "lab";
};
