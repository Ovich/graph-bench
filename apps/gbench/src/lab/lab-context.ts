// What every lab entry is handed: the instance's context with the folder's records (see-graph#D39).
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";

export type LabContext = VerbContext<Records> & {
	/** `resend --unpriced-ok '<their words>'`: this send's calls of a model with no price go as $0 (FIX4). */
	unpricedOk?: string;
};

/** What a read of the labs needs: the records alone (the read API's routes). */
export type LabReadContext = Pick<LabContext, "records" | "notes">;
