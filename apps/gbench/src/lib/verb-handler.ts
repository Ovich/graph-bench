// What the instance hands every verb's handler, and a handler's shape (see-graph#D39, c1-F1): features import this,
// never an instance/ file, so the route table stays the only crossing.
import type { VerbAnswer, VerbRequest } from "@graph-bench/contracts";
// AGENTS EXCEPTION (rule 1): lib/ names records here, type-only, because this is the one shape every feature's verb
// takes; packages/contracts cannot see the app's Records, and keeping it in instance/ brings back the cycle
// instance <-> features (c1-F1, F14).
import type { Records } from "../records";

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
