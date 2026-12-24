// Every place of the Experiments screen, read from the address the page carries in its `lab` field: every experiment, one
// of them down to a pair, a draft not started, what one is made of, its labels, a sample's run, the call labs and one lab. The only place the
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
}: Pick<ExperimentPlace, "comparison" | "version">): string | undefined =>
	comparison === undefined ? version : `compare:${comparison}`;

export type ExperimentsPlace =
	| { screen: "overview" }
	| ({ screen: "experiment" } & ExperimentPlace)
	/** One drafted and not started, by its file. */
	| { screen: "draft"; file: string }
	/** What an experiment is made of, at one set of its questions when named. */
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

const DRAFT = /^setup:(.+)$/;

/** `setup:experiments/intake.yaml`: the experiment that file drafts, until it is started. */
export const draftAddressOf = (file: string): string => `setup:${file}`;

const EXPERIMENT =
	/^exp:(\d+)(?:\/(?:compare:(\d+)|([^/:]+))(?:\/(?:(p\d+)|([^/]+)))?)?$/;
/** A sample's id: `exp:<n>/<case>/<version>/<k>`. */
const SAMPLE = /^exp:\d+\/[^/]+\/[^/]+\/\d+$/;

/** `exp:<n>[/compare:<m>[/<pair>]]`, as the bench prints them; `exp:<n>/<version>[/<pair>]` before its judges; a case's own,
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
	if (!address) return { screen: "overview" };
	if (address === LABS_ADDRESS) return { screen: "labs" };
	const [, file] = DRAFT.exec(address) ?? [];
	if (file) return { screen: "draft", file };
	const [, setupOf, rubric] = SETUP.exec(address) ?? [];
	if (setupOf)
		return {
			screen: "setup",
			experiment: Number(setupOf),
			...(rubric ? { rubric: Number(rubric) } : {}),
		};
	const calibration = calibrationPlaceOf(address);
	if (calibration) return { screen: "calibration", calibration };
	const [, experiment, comparison, version, pair, caseName] =
		EXPERIMENT.exec(address) ?? [];
	if (experiment)
		return {
			screen: "experiment",
			experiment: Number(experiment),
			...(comparison ? { comparison: Number(comparison) } : {}),
			...(version ? { version } : {}),
			...(pair ? { pair } : {}),
			...(caseName ? { caseName } : {}),
		};
	if (SAMPLE.test(address)) return { screen: "sample", id: address };
	return { screen: "lab", name: address };
}

/** An address the hash keeps as it is: every place but the overview and a lab, which have their own forms. */
export const isExperimentsAddress = (address: string): boolean => {
	const { screen } = experimentsPlaceOf(address);
	return screen !== "overview" && screen !== "lab";
};
