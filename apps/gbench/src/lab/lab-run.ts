// A Run from the page (call-lab#D7): one column's context sent n times with the app's own key, through the same
// refusals of the budget and the same sends as a resend, answered once they are under way.

import type { LabRunAnswer, LabRunAsk } from "@graph-bench/contracts";
import { appKeyOf } from "./app-key";
import type { LabContext } from "./lab-context";
import { launchedPlan } from "./lab-sending";
import { columnOf } from "./reading/lab-columns";
import { noKeyText } from "./reading/run-key";
import { stopOf } from "./run-stop";
import { inFlightOf } from "./send-room";

const STILL_SENDING = "Samples are still under way.";

/** `POST /api/labs/:name/run`; null for no such lab. */
export function ranFromPage(
	context: LabContext,
	name: string,
	{ of, n }: LabRunAsk,
): LabRunAnswer | null {
	const lab = context.records.labs.get(name);
	const column = lab ? columnOf(context, lab, of) : undefined;
	if (!column) return null;
	const inFlight = inFlightOf(context, column);
	if (inFlight > 0) return { stop: STILL_SENDING };
	const key = appKeyOf(context.folder);
	const stop = stopOf(context, column, n, { hasKey: !!key, inFlight });
	if (stop !== undefined || !column.plan)
		return { stop: stop ?? noKeyText(context.records.project.folder) };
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
