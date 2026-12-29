// A Run from the page (call-lab#D7): one column's context sent n times with the app's own key, through the same
// refusals of the budget and the same sends as a resend, answered once they are under way.

import type { LabRunAnswer, LabRunAsk } from "@graph-bench/contracts";
import { Cost, capOf, spendingOf } from "../cost";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { appKeyOf } from "./app-key";
import { type Column, columnOf } from "./lab-columns";
import type { LabContext } from "./lab-context";
import { launchedPlan, modelOf, planRefusal } from "./lab-sending";
import { roomOf } from "./send-room";

export const NO_KEY =
	"No ANTHROPIC_API_KEY in the app's env file: add it to run.";
const STILL_SENDING = "Samples are still under way.";

/** Why `n` samples of the column cannot go now, in the page's words; undefined when they may. */
export function stopOf(
	context: LabContext,
	column: Column,
	n: number,
	hasKey: boolean,
): string | undefined {
	if (column.cannot || !column.plan) return column.cannot;
	if (!hasKey) return NO_KEY;
	if (!planRefusal(context, column.plan, n)) return undefined;
	const model = modelOf(column.plan.written);
	const price = Cost.mostOfSend(
		context,
		model,
		column.plan.written.body.toString("utf8"),
	);
	if (price === null)
		return `No price is known for ${model}. Tell your agent to run it.`;
	const spending = spendingOf(context.records);
	if (!capOf(context.records) || !spending)
		return "No budget yet. Tell your agent one to run more.";
	return `${plural(n, "run")} could pass the budget: ${moneyText(spending.left)} left of ${moneyText(spending.cap.dollars)}. Tell your agent the new budget to go on.`;
}

/** `POST /api/labs/:name/run`; null for no such lab. */
export function ranFromPage(
	context: LabContext,
	name: string,
	{ of, n }: LabRunAsk,
): LabRunAnswer | null {
	const lab = context.records.labs.get(name);
	const column = lab ? columnOf(context, lab, of) : undefined;
	if (!column) return null;
	if (roomOf(context.records).inFlight(column.name) > 0)
		return { stop: STILL_SENDING };
	const key = appKeyOf(context.folder);
	const stop = stopOf(context, column, n, !!key);
	if (stop !== undefined || !column.plan) return { stop: stop ?? NO_KEY };
	// the recorded call moves nothing: not the files, not the base a resend compares them with
	const { done } = launchedPlan(
		{ ...context, send: key },
		{ lab: column.lab, index: column.index, direct: !column.isEdited },
		column.plan,
		n,
		undefined,
	);
	// its tries are on record whatever it ends in
	done.catch(() => undefined);
	return { started: n };
}
