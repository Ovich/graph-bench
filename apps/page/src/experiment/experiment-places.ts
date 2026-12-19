// Every place of the Experiments screen, read from the address the page carries in its `lab` field (node-replay T11):
// the overview, the start wizard, a calibration, a comparison and its pair, a sample's run, the call labs and one lab. The only place the
// page reads or writes these text forms; an address with `:` or `/` is never a lab's name, which has neither.
import {
	type CalibrationPlace,
	calibrationPlaceOf,
} from "./calibration-address";

export type ExperimentsPlace =
	| { screen: "overview" }
	/** The start wizard (T10): an experiment's, or the open draft's (`experiment` absent). */
	| { screen: "wizard"; experiment?: number; rubric?: number }
	| { screen: "calibration"; calibration: CalibrationPlace }
	| {
			screen: "comparison";
			experiment: number;
			comparison: number;
			pair?: string;
	  }
	| { screen: "sample"; id: string }
	| { screen: "labs" }
	| { screen: "lab"; name: string };

/** The overview's read. */
export const OVERVIEW_PATH = "/api/experiments";

/** The call labs, listed (the scratch pad, node-replay#D8). */
export const LABS_ADDRESS = "labs:";

/** The open draft's start wizard, whichever experiment it is: the rail's New experiment. */
export const WIZARD_ADDRESS = "wizard:";
const WIZARD = /^exp:(\d+)\/wizard(?:\/rubric:(\d+))?$/;

/** `exp:<n>/wizard[/rubric:<k>]`: experiment `n` as its start wizard shows it, at one of its rubrics when named. */
export const wizardAddressOf = (experiment: number, rubric?: number): string =>
	`exp:${experiment}/wizard${rubric ? `/rubric:${rubric}` : ""}`;

const COMPARISON = /^exp:(\d+)\/compare:(\d+)(?:\/(p\d+))?$/;
/** A sample's id: `exp:<n>/<case>/<version>/<k>` or `scratch/<case>/<version>/<k>`. */
const SAMPLE = /^(?:exp:\d+|scratch)\/[^/]+\/[^/]+\/\d+$/;

/** `exp:<n>/compare:<m>[/<pair>]`, the form the page's foot shows. */
export const comparisonAddressOf = (
	experiment: number,
	comparison: number,
	pair?: string,
): string => `exp:${experiment}/compare:${comparison}${pair ? `/${pair}` : ""}`;

export function experimentsPlaceOf(address: string): ExperimentsPlace {
	if (!address) return { screen: "overview" };
	if (address === LABS_ADDRESS) return { screen: "labs" };
	if (address === WIZARD_ADDRESS) return { screen: "wizard" };
	const [, wizardOf, rubric] = WIZARD.exec(address) ?? [];
	if (wizardOf)
		return {
			screen: "wizard",
			experiment: Number(wizardOf),
			...(rubric ? { rubric: Number(rubric) } : {}),
		};
	const calibration = calibrationPlaceOf(address);
	if (calibration) return { screen: "calibration", calibration };
	const [, experiment, comparison, pair] = COMPARISON.exec(address) ?? [];
	if (experiment && comparison)
		return {
			screen: "comparison",
			experiment: Number(experiment),
			comparison: Number(comparison),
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
