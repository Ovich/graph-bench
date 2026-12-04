// The control API's verb answer (see-graph#D11): the verb's handler, then its Activity row (the text's first line).
import type { VerbAnswer, VerbName, VerbRequest } from "@graph-bench/contracts";
import { labLinkedBy } from "../lab";
import { gbenchLine } from "../lib/command-lines";
import { type InstanceContext, verbRoutes } from "./verb-routes";

/** The verbs whose answer moves the page (see-graph#D28), when they did not fail or refuse. */
const actingVerbs = new Set<VerbName>([
	"attach",
	"run",
	"resume",
	// call-labs D35 (5): a lab opened or sent moves a following page to the lab
	"lab",
	"resend",
]);
const actingExits = new Set([0, 3, 6]);

/** `gbench://<project>/lab:<name>` → its lab; `gbench://<project>/<graph_id>/<run>` → its graph and run, as far as it goes. */
function addressedPlace(address: string): {
	graphId?: string;
	run?: string;
	lab?: string;
} {
	const lab = labLinkedBy(address);
	if (lab !== undefined) return { lab };
	const [, graphId, run] = address.replace(/^gbench:\/\//, "").split("/");
	return { graphId: graphId || undefined, run: run || undefined };
}

/** The command the agent ran, as it would type it (v4-F16): `brief` is the bare `gbench`. */
function commandOf(verb: VerbName, request: VerbRequest): string {
	const flags = Object.entries(request.flags).flatMap(([flag, value]) =>
		value === true
			? [`--${flag}`]
			: value === false
				? []
				: [`--${flag}`, value],
	);
	// A value the CLI read from a file or stdin reaches the instance as text, its path not: named by its flag (v4-F16).
	const readValues = [
		...(request.inputText !== undefined &&
		request.flags.input === undefined &&
		verb !== "resend"
			? ["--input-file", "<file>"]
			: []),
		...(request.valueText !== undefined && request.flags.value === undefined
			? ["--value-file", "<file>"]
			: []),
		...(request.inputText !== undefined && verb === "resend"
			? ["--patch", "<file>"]
			: []),
	];
	return gbenchLine(
		...(verb === "brief" ? [] : [verb]),
		...request.args,
		...flags,
		...readValues,
	);
}

export async function answerVerb(
	context: InstanceContext,
	verb: VerbName,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const answer = await verbRoutes[verb](context, request);
	context.records.activity.add({
		kind: "verb",
		act: actingVerbs.has(verb) && actingExits.has(answer.exit),
		...addressedPlace(answer.address),
		command: commandOf(verb, request),
		text: answer.text.split("\n")[0] ?? "",
	});
	return answer;
}
