// A call of an experiment's replay (call-lab#D1), as the experiment's lines name it: its request and its answer are the
// records' sample's.

import {
	forExperiment,
	type RecordsReader,
	type SampleCallRecord,
	versionNumbersOf,
} from "../../records/reader";
import type { LabReadContext } from "./lab-context";

export const REPLAY_CALL_FORM = "exp:<n>/<version>/<case>/<replay>/<call>";

/** The sample's call an address names, and where it is held; why not, in one line. */
export function replayCallOf(
	context: LabReadContext,
	address: string,
):
	| {
			call: SampleCallRecord;
			graphId: string;
			/** The replay as the address names it, its version in the experiment's numbering. */
			sample: string;
			/** Its id in `records`, the records as its experiment sees them. */
			id: string;
			records: RecordsReader;
			place: number;
	  }
	| string {
	const parts = /^exp:(\d+)\/([^/]+)\/([^/]+)\/(\d+)\/(\d+)$/.exec(address);
	if (!parts) return `a replay's call is ${REPLAY_CALL_FORM}, not ${address}`;
	const [, n, version = "", caseName, replay, place] = parts;
	const experiment = context.records.experiments.get(Number(n));
	if (!experiment) return `no experiment exp:${n}`;
	const its = forExperiment(context.records, experiment);
	const kept = versionNumbersOf(its, experiment).kept(version);
	const id = `exp:${n}/${caseName}/${kept}/${replay}`;
	const sample = its.samples.get(id);
	const call = sample?.calls[Number(place) - 1];
	if (!sample) return `no replay exp:${n}/${version}/${caseName}/${replay}`;
	if (!call)
		return `no call ${place} in that replay: it made ${sample.calls.length}`;
	return {
		call,
		graphId: experiment.setup.file.read.workOn.graph,
		sample: `exp:${n}/${caseName}/${version}/${replay}`,
		id,
		records: its,
		place: Number(place),
	};
}
