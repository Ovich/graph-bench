// A verb's answer as the instance gives it (PD42 envelope, PD33 exit): one builder for every feature (c1-F2).
import { EXIT, type ExitCode, type VerbAnswer } from "@graph-bench/contracts";
import type { InstanceContext } from "./verb-handler";

export function answerOf(
	context: InstanceContext,
	kind: string,
	text: string,
	next: string[],
	exit: ExitCode,
	data: unknown = {},
): VerbAnswer {
	return {
		kind,
		address: `gbench://${context.records.project.name}`,
		data,
		truncated: false,
		next,
		text,
		exit,
	};
}

/** A refusal: its reason, the right form as `next:`, exit 2. */
export function refused(
	context: InstanceContext,
	kind: string,
	why: string,
	next: string[],
): VerbAnswer {
	return answerOf(context, kind, why, next, EXIT.refused, { refused: why });
}

/**
 * D14, PD42 (v1-F5): the answer is about `about` (`<graph_id>`, `<graph_id>/<run>`, `<graph_id>/thread:<id>`):
 * the envelope's address is its canonical one, and the text prints it once, last.
 */
export function aboutAddress(
	context: InstanceContext,
	answer: VerbAnswer,
	about: string,
): VerbAnswer {
	const address = `gbench://${context.records.project.name}/${about}`;
	return { ...answer, address, text: `${answer.text}\naddress: ${address}` };
}
