// A month of what each day's money went on: read as the budget's panel opens, never with the page's poll.
import type { SpendMonth } from "@graph-bench/contracts";
import {
	isMonth,
	monthNow,
	readSpendAhead,
	spendMonthOf,
} from "../cost/reading";
import { workSlices } from "../lib/work-slices";
import type { PageAnswers } from "./answers";

export const spendRoutes = ({ records, forPage }: PageAnswers) => ({
	/** The month under way. */
	"/api/spending": forPage(() => monthAnswer(records)),
	"/api/spending/:month": forPage(({ params }: Bun.BunRequest<string>) =>
		isMonth(params.month ?? "")
			? monthAnswer(records, params.month)
			: new Response(`no month ${params.month}`, { status: 404 }),
	),
});

async function monthAnswer(
	records: PageAnswers["records"],
	month = monthNow(records),
): Promise<Response> {
	await readSpendAhead(records, workSlices(), month);
	return Response.json(
		records.atOneMoment(
			() => spendMonthOf(records, month) satisfies SpendMonth,
		),
	);
}
