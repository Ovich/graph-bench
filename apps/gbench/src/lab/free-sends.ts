// What a lab may send (node-replay#D8, #D17): a lab is a scratch pad. While no budget is set, the original context's first
// samples and its asks go as they are; every other send, and once one is set every send, only within it, counted on the lab
// alone, never on an experiment.
import { EXIT } from "@graph-bench/contracts";
import { capGate, dayBudgetOf } from "../cost";
import type { LabContext } from "./lab-context";

/** What a send is: the unchanged original context within its free samples, an ask, or a counted send. */
export type SendKind = "free" | "counted" | "ask";

/** Why a send does not go, its exit and `next:`. */
export interface SendRefusal {
	exit: 2;
	why: string;
	next: string[];
}

/**
 * The refusal of a send, undefined when it goes: a free send or an ask goes while no cap is set; any other only within the
 * project's cap, `estimate` the most it may cost (null: no price known, so nothing to hold against what is left);
 * `unpricedModels`, the models it calls that have no price.
 */
export function paidSendRefusal(
	context: LabContext,
	kind: SendKind,
	estimate: number | null,
	what: string,
	unpricedModels: readonly string[] = [],
): SendRefusal | undefined {
	if (kind !== "counted" && !dayBudgetOf(context.records)) return undefined;
	// FIX4: a model with no price is refused as the other sends' are, unless the person took it as $0 for this send
	const stopped = capGate(context.records, estimate, what, {
		models: unpricedModels,
		...(context.unpricedOk ? { ok: context.unpricedOk } : {}),
		...(context.command ? { sendLine: context.command } : {}),
	});
	return stopped
		? { exit: EXIT.refused, why: stopped.refused, next: stopped.next }
		: undefined;
}
