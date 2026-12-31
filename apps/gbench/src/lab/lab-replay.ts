// A lab from a call of an experiment's replay (call-lab#D1): its request and its answer come from the records' sample,
// named as the experiment's lines name it, `exp:<n>/<version>/<case>/<replay>/<call>`.
import type { VerbAnswer } from "@graph-bench/contracts";
import { refused } from "../lib/verb-answers";
import type { LabContext } from "./lab-context";
import { madeLab } from "./lab-opening";
import { writtenOfRequest } from "./reading/found-call";
import { replayCallOf } from "./reading/replay-call";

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
