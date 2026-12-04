// The control API's route table (see-graph#D39): one line per verb, to the handler its feature exports.
// A seat that builds a verb's handler replaces its `notYet` here, and nothing else.
import type { VerbAnswer, VerbName, VerbRequest } from "@graph-bench/contracts";
import { attachVerb, briefVerb } from "../discovery";
import type { Records } from "../records";

/** What the instance hands every verb's handler. */
export interface InstanceContext {
	/** The folder the instance serves (its real path). */
	folder: string;
	/** The instance's time, injected so a test can pin it. */
	clock: () => Date;
	/** `GBENCH_ATTACH_AUTHORIZATION` as the instance read it at its start (see-graph#D13); never stored or printed. */
	authHeader: string | undefined;
	/** The folder's records; the instance is their only writer (see-graph#D10). */
	records: Records;
}

export type VerbHandler = (
	context: InstanceContext,
	request: VerbRequest,
) => Promise<VerbAnswer>;

const notYet: VerbHandler = async (context, request) => ({
	kind: request.verb,
	address: `gbench://${context.records.project.name}`,
	data: { refused: "not yet: sprint 2" },
	truncated: false,
	next: ["gbench doctor"],
	text: "not yet: sprint 2",
	exit: 2,
});

export const verbRoutes: Record<VerbName, VerbHandler> = {
	brief: briefVerb,
	attach: attachVerb,
	run: notYet,
	wait: notYet,
	resume: notYet,
	show: notYet,
};
