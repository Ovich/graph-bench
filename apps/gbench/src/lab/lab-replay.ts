// A lab from a call of an experiment's replay (call-lab#D1): its request and its answer come from the records' sample,
// named as the experiment's lines name it, `exp:<n>/<version>/<case>/<replay>/<call>`.
import type { VerbAnswer } from "@graph-bench/contracts";
import { refused } from "../lib/verb-answers";
import { Records, type SampleCallRecord, versionNumbersOf } from "../records";
import type { LabContext, LabReadContext } from "./lab-context";
import { madeLab } from "./lab-opening";
import { writtenOfRequest } from "./lab-reimport";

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
			records: Records;
			place: number;
	  }
	| string {
	const parts = /^exp:(\d+)\/([^/]+)\/([^/]+)\/(\d+)\/(\d+)$/.exec(address);
	if (!parts) return `a replay's call is ${REPLAY_CALL_FORM}, not ${address}`;
	const [, n, version = "", caseName, replay, place] = parts;
	const experiment = context.records.experiments.get(Number(n));
	if (!experiment) return `no experiment exp:${n}`;
	const its = Records.forExperiment(context.records as Records, experiment);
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

/** `gbench lab exp:<n>/<version>/<case>/<replay>/<call> --as <name>`. */
export function fromReplay(
	context: LabContext,
	typed: string,
	name: string,
): VerbAnswer {
	const found = replayCallOf(context, typed);
	if (typeof found === "string")
		return refused(context, "lab", found, ["gbench lab --help"]);
	const { call, graphId } = found;
	const request = call.request as { messages?: unknown } | undefined;
	if (!Array.isArray(request?.messages))
		return refused(
			context,
			"lab",
			`${typed}: this replay's request was not captured, only its decoded messages: a lab needs the request`,
			["gbench lab --help"],
		);
	return madeLab(
		context,
		name,
		{
			from: "replay",
			address: typed,
			node: call.node,
			...(call.label ? { label: call.label } : {}),
		},
		writtenOfRequest(Buffer.from(JSON.stringify(request), "utf8")),
		{
			language:
				context.records.graphs.languageOf(graphId) === "js" ? "js" : "python",
			capture: "exact",
			exact: true,
		},
		`lab ${name}  from ${typed} (${call.node})  ${call.model ?? ""}`.trimEnd(),
	);
}
