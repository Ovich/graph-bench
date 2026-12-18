// What a lab may send (node-replay#D8, #D17): a lab is a scratch pad, so the original context's free samples and asks go
// as they are; a changed send (an edit, --without, past the free samples) is paid, under the project's spending cap,
// and counted on the lab alone, never on an experiment or a keep.
import { EXIT } from "@graph-bench/contracts";
import { capGate } from "../cost";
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
 * The refusal of a send, undefined when it goes: a free send or an ask always goes; a counted one only within the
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
	if (kind !== "counted") return undefined;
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
