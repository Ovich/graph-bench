// Every place of the Experiments screen, read from the address the page carries in its `lab` field: every experiment, one
// of them down to a pair, what it is made of, its labels, a sample's run, the call labs and one lab. The only place the
// page reads or writes these text forms; an address with `:` or `/` is never a lab's name, which has neither.
import {
	type CalibrationPlace,
	calibrationPlaceOf,
} from "./calibration-address";

/** An experiment, one of its comparisons (a version against another), one pair of it. */
export interface ExperimentPlace {
	experiment: number;
	comparison?: number;
	pair?: string;
}

export type ExperimentsPlace =
	| { screen: "overview" }
	| ({ screen: "experiment" } & ExperimentPlace)
	/** What an experiment is made of. */
	| { screen: "setup"; experiment: number; rubric?: number }
	| { screen: "calibration"; calibration: CalibrationPlace }
	| { screen: "sample"; id: string }
	| { screen: "labs" }
	| { screen: "lab"; name: string };

/** The overview's read. */
export const OVERVIEW_PATH = "/api/experiments";

/** The call labs, listed (the scratch pad, node-replay#D8). */
export const LABS_ADDRESS = "labs:";

const SETUP = /^exp:(\d+)\/setup(?:\/rubric:(\d+))?$/;

/** `exp:<n>/setup[/rubric:<k>]`: what experiment `n` is made of, at one set of its questions when named. */
export const setupAddressOf = (experiment: number, rubric?: number): string =>
	`exp:${experiment}/setup${rubric ? `/rubric:${rubric}` : ""}`;

const EXPERIMENT = /^exp:(\d+)(?:\/compare:(\d+)(?:\/(p\d+))?)?$/;
/** A sample's id: `exp:<n>/<case>/<version>/<k>` or `scratch/<case>/<version>/<k>`. */
const SAMPLE = /^(?:exp:\d+|scratch)\/[^/]+\/[^/]+\/\d+$/;

/** `exp:<n>[/compare:<m>[/<pair>]]`, as the bench prints them. */
export const experimentAddressOf = ({
	experiment,
	comparison,
	pair,
}: ExperimentPlace): string =>
	[
		`exp:${experiment}`,
		...(comparison === undefined ? [] : [`compare:${comparison}`]),
		...(comparison !== undefined && pair ? [pair] : []),
	].join("/");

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
	const calibration = calibrationPlaceOf(address);
	if (calibration) return { screen: "calibration", calibration };
	const [, experiment, comparison, pair] = EXPERIMENT.exec(address) ?? [];
	if (experiment)
		return {
			screen: "experiment",
			experiment: Number(experiment),
			...(comparison ? { comparison: Number(comparison) } : {}),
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
