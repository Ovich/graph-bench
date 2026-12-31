// What a lab may send (node-replay#D8, #D17): a lab is a scratch pad. While no budget is set, the original context's first
// samples and its asks go as they are; every other send, and once one is set every send, only within it, counted on the lab
// alone, never on an experiment.
import { EXIT } from "@graph-bench/contracts";
import {
	CostReading,
	dayBudgetOf,
	type refusedByCap,
} from "../../cost/reading";
import { plural } from "../../lib/plural";
import type { LabReadContext } from "./lab-context";
import { isFreeSend, type PlannedVariant } from "./planned-variant";
import { modelOf } from "./sent-model";

/** What a send is: the unchanged original context within its free samples, an ask, or a counted send. */
export type SendKind = "free" | "counted" | "ask";

/** Why a send does not go, its exit and `next:`. */
export interface SendRefusal {
	exit: 2;
	why: string;
	next: string[];
}

type RefusedByCap = typeof refusedByCap;

/** What is sent and not answered yet, as the bench's memory has it, or as the records say it to a view (`now`). */
export interface SendsUnderWay {
	/** A variant's samples not ended. */
	inFlight(variant: string): number;
	/** Whether the project's cap stops a paid send, what the runs under way hold counted. */
	refusedByCap(
		...asked: Parameters<RefusedByCap> extends [
			unknown,
			unknown,
			...infer Asked,
		]
			? Asked
			: never
	): ReturnType<RefusedByCap>;
}

/** The line that asks for the send, and what the person took as $0 for it. */
export type SendAsked = LabReadContext & {
	unpricedOk?: string;
	command?: string;
	underWay: SendsUnderWay;
};

/**
 * The refusal of a send, undefined when it goes: a free send or an ask goes while no cap is set; any other only within the
 * project's cap, `estimate` the most it may cost (null: no price known, so nothing to hold against what is left);
 * `unpricedModels`, the models it calls that have no price.
 */
export function paidSendRefusal(
	context: SendAsked,
	kind: SendKind,
	estimate: number | null,
	what: string,
	unpricedModels: readonly string[] = [],
): SendRefusal | undefined {
	if (kind !== "counted" && !dayBudgetOf(context.records)) return undefined;
	// FIX4: a model with no price is refused as the other sends' are, unless the person took it as $0 for this send
	const stopped = context.underWay.refusedByCap(estimate, what, {
		models: unpricedModels,
		...(context.unpricedOk ? { ok: context.unpricedOk } : {}),
		...(context.command ? { sendLine: context.command } : {}),
	});
	return stopped
		? { exit: EXIT.refused, why: stopped.refused, next: stopped.next }
		: undefined;
}

/** What a planned send is: free within the original context's free samples, else counted. */
export function sendKindOf(
	context: SendAsked,
	plan: PlannedVariant,
	n: number,
): SendKind {
	// a failed try gave no answer: it uses up no free one; one in flight does, sent yet or not
	const held =
		context.records.tries.answeredOf(plan.name).count +
		context.underWay.inFlight(plan.name);
	return isFreeSend(plan, n, held) ? "free" : "counted";
}

/** Whether this plan's `n` samples may go: free ones always, a changed send within the project's cap (node-replay#D17). */
export function planRefusal(
	context: SendAsked,
	plan: PlannedVariant,
	n: number,
): SendRefusal | undefined {
	const kind = sendKindOf(context, plan, n);
	const model = modelOf(plan.written);
	const price = CostReading.mostOfSend(
		context,
		model,
		plan.written.body.toString("utf8"),
	);
	return paidSendRefusal(
		context,
		kind,
		price === null ? null : price * n,
		`a ${kind === "counted" ? "changed " : ""}send of v:${plan.name} (${plural(n, "sample")}, priced at their max_tokens)`,
		price === null && model ? [model] : [],
	);
}
