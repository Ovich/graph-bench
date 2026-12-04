// The control API's route table (see-graph#D39): one line per verb, to the handler its feature exports.
// A seat that builds a verb's handler adds its line here, and nothing else.
import type { VerbAnswer, VerbName, VerbRequest } from "@graph-bench/contracts";
import { attachVerb, briefVerb } from "../discovery";
import type { Records } from "../records";
import { resumeVerb, runVerb, showVerb, waitVerb } from "../runs";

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

export const verbRoutes: Record<VerbName, VerbHandler> = {
	brief: briefVerb,
	attach: attachVerb,
	run: runVerb,
	wait: waitVerb,
	resume: resumeVerb,
	show: showVerb,
};
