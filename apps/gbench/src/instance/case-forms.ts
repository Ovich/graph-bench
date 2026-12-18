// The forms of `lab` and `show` that are cases' and replay's (node-replay §3): `lab --from-runs <graph> --node <n>` makes
// cases, `show case <name>` and `show sample <id>` read them; every other form stays the lab's and runs/'s.
import { casesFromRunsVerb, showCaseAnswer } from "../cases";
import { labVerb } from "../lab";
import { showSampleAnswer } from "../replay";
import { showVerb } from "../runs";
import type { VerbHandler } from "./verb-routes";

export const labOrCasesVerb: VerbHandler = (context, request) =>
	request.flags.node !== undefined && request.flags["from-runs"] !== undefined
		? casesFromRunsVerb(context, request)
		: labVerb(context, request);

export const showOrSampleVerb: VerbHandler = async (context, request) => {
	const [form, name] = request.args;
	if (form === "case") return showCaseAnswer(context, name);
	if (form === "sample")
		return showSampleAnswer(
			context,
			name,
			typeof request.flags.node === "string" ? request.flags.node : undefined,
		);
	return showVerb(context, request);
};
