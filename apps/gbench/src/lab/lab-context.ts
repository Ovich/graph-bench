// What every lab entry is handed: the instance's context with the folder's records (see-graph#D39).
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";

export type LabContext = VerbContext<Records>;

/** What a read of the labs needs: the records alone (the read API's routes). */
export type LabReadContext = Pick<LabContext, "records">;
