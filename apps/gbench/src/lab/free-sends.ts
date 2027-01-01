// Whether a lab's send may go (`reading/free-sends.ts`), what is under way told by the bench that sends it.
import { capGate } from "../cost";
import type { LabContext } from "./lab-context";
import {
	planRefusal as planRefusalOf,
	type SendAsked,
	type SendKind,
	type SendRefusal,
	sendKindOf,
	paidSendRefusal as sendRefusalOf,
} from "./reading/free-sends";
import type { PlannedVariant } from "./reading/planned-variant";
import { roomOf } from "./send-room";

/** The act that asks, with what is under way as it goes. */
export const askedNow = (context: LabContext): LabContext & SendAsked => ({
	...context,
	underWay: {
		inFlight: (variant) => roomOf(context.records).inFlight(variant),
		refusedByCap: (...asked) => capGate(context.records, ...asked),
	},
});

export const paidSendRefusal = (
	context: LabContext,
	kind: SendKind,
	estimate: number | null,
	what: string,
	unpricedModels?: readonly string[],
): SendRefusal | undefined =>
	sendRefusalOf(askedNow(context), kind, estimate, what, unpricedModels);

export const planRefusal = (
	context: LabContext,
	plan: PlannedVariant,
	n: number,
): SendRefusal | undefined => planRefusalOf(askedNow(context), plan, n);

export const plannedKindOf = (
	context: LabContext,
	plan: PlannedVariant,
	n: number,
): SendKind => sendKindOf(askedNow(context), plan, n);
