// Why samples of a lab's column cannot go now, in the page's words: said beside Run before it is pressed, and to who presses
// it.

import { budgetWords, Cost, spendingOf } from "../cost";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import type { SendAsked } from "./free-sends";
import { planRefusal } from "./free-sends";
import type { Column } from "./reading/lab-columns";
import { noKeyText } from "./reading/run-key";
import { modelOf } from "./sent-model";

/** Why `n` samples of the column cannot go now, in the page's words; undefined when they may. */
export function stopOf(
	context: SendAsked,
	column: Column,
	n: number,
	{ hasKey, inFlight }: { hasKey: boolean; inFlight: number },
): string | undefined {
	if (column.cannot || !column.plan) return column.cannot;
	if (!hasKey) return noKeyText(context.records.project.folder);
	if (!planRefusal(context, column.plan, n, inFlight)) return undefined;
	const model = modelOf(column.plan.written);
	const price = Cost.mostOfSend(
		context,
		model,
		column.plan.written.body.toString("utf8"),
	);
	if (price === null)
		return `No price is known for ${model}. Tell your agent to run it.`;
	const spending = spendingOf(context.records);
	if (!spending) return "No daily budget yet. Tell your agent one to run more.";
	return `${plural(n, "run")} could pass today's budget: ${moneyText(spending.left)} left of ${budgetWords(spending)}. Tell your agent how much more it may spend today.`;
}
