// experiment (node-replay §3, rebuilt): a question answered on node replay. The draft and its wizard (cases → versions →
// rubric → mandate → start), the mandate's gate before any spend, rounds of samples on versions, the person's answers,
// notes on samples. compare/ reads it, never writes it; lab/ never imports it (node-replay#D8).
import type { ExperimentState } from "@graph-bench/contracts";
import { roundLineOf } from "../lib/command-lines";
import type { Records, SampleRecord } from "../records";
import { okLineOf } from "./experiment-show";
import { experimentAddress, openStepOf, stateOf } from "./experiment-state";

export { roundHoldSeconds, roundVerb } from "./experiment-rounds";
export { RUBRIC_FORM, readRubric } from "./experiment-rubric";
export {
	experimentVerbOf,
	type RubricChecks,
	showExperimentAnswer,
} from "./experiment-verb";
export {
	EXPORT_KINDS,
	type ExportRow,
	exportVerbOf,
	type JudgingRows,
} from "./export-verb";
export { humanVerb, waitForHuman } from "./human-verb";
export { noteVerb } from "./note-verb";
export { notesVerb } from "./notes-verb";

export const Experiment = {
	/** The open experiment once started (running, paused, waiting, budget reached); a draft or none: undefined. */
	judged(records: Records): ExperimentState | undefined {
		const open = records.experiments.open();
		return open && open.state !== "draft" ? stateOf(records, open) : undefined;
	},
	/** Experiment `n`'s samples on one version, those reused from another experiment included. */
	samplesOf(records: Records, n: number, version: string): SampleRecord[] {
		return records.experiments
			.held(n)
			.filter((each) => each.version === version)
			.flatMap((each) => {
				const sample = records.samples.get(each.sampleId);
				return sample && !sample.aside ? [sample] : [];
			});
	},
	stateOf,
	/** Experiment `n` as it stands, ended too; undefined when there is none. */
	numbered(records: Records, n: number): ExperimentState | undefined {
		const record = records.experiments.get(n);
		return record ? stateOf(records, record) : undefined;
	},
	/** A version just added: the running experiment's round it joins with, else the draft's line. */
	versionLineAfter(records: Records, version: string): string | undefined {
		const open = records.experiments.open();
		return open && open.state !== "draft"
			? roundLineOf(open.setup.cases?.tuning, version)
			: this.draftLineAfter(records, "versions");
	},
	/** The open draft's line once its cases or versions are made elsewhere (lab, version), while that step is open. */
	draftLineAfter(
		records: Records,
		step: "cases" | "versions",
		tag?: string,
	): string | undefined {
		const open = records.experiments.open();
		if (open?.state !== "draft" || openStepOf(open.setup) !== step)
			return undefined;
		const address = experimentAddress(open.n);
		return step === "cases" && tag
			? `gbench experiment ${address} --cases ${tag} --ok '<their words>'`
			: okLineOf(address);
	},
};
