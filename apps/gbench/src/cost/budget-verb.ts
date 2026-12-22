// `gbench budget [<dollars> --ok '<their words>']` (node-replay#D17): the project's one spending cap, set in the
// person's words, no period; alone, the cap with what is spent and left, split by where it went.
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { localTimeText } from "../lib/local-time";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import { type Records, SPENT_ON_DROPPED_KEY } from "../records";
import { CAP_LINE, setCap, spendingOf } from "./spending-cap";

/** `5`, `$5`, `2.50`: dollars, 0 or more; undefined for anything else. */
function dollarsOf(typed: string): number | undefined {
	const figure = typed.trim().replace(/^\$/, "");
	if (!/^\d+(\.\d+)?$/.test(figure)) return undefined;
	return Number(figure);
}

function shownAnswer(context: VerbContext<Records>): VerbAnswer {
	const spending = spendingOf(context.records);
	if (!spending)
		return answerOf(
			context,
			"budget",
			"no spending cap set: nothing paid is sent (an experiment's replays, a lab's changed sends, runs gbench starts) until the person sets one; a lab's original context up to 3 samples, and its asks, go",
			[CAP_LINE],
			EXIT.done,
			{ cap: null },
		);
	const { cap, spent, left } = spending;
	const carried = Number(context.records.meta.get(SPENT_ON_DROPPED_KEY) ?? 0);
	const estimated = context.records.samples.estimatedSince(cap.since);
	const unanswered = context.records.samples.unansweredSince(cap.since);
	return answerOf(
		context,
		"budget",
		[
			`cap ${moneyText(cap.dollars)} · spent ${moneyText(spent.total)} · left ${moneyText(left)}`,
			`  experiments ${moneyText(spent.experiments)}${carried ? ` (${moneyText(carried)} carried from experiments an upgrade dropped)` : ""}${estimated ? ` (${moneyText(estimated)} estimated: calls answered without token counts)` : ""}${unanswered ? ` (${plural(unanswered, "call")} never answered, refused by the API or the run cut: not billed)` : ""} · labs ${moneyText(spent.labs)} · recordings ${moneyText(spent.recordings)}`,
			`set ${localTimeText(cap.at)}: "${cap.ok}"${cap.since === cap.at ? "" : ` · counted since ${localTimeText(cap.since)}`}`,
		].join("\n"),
		[],
		EXIT.done,
		spending,
	);
}

export async function budgetVerb(
	context: VerbContext<Records>,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const [typed] = request.args;
	if (typed === undefined) return shownAnswer(context);
	const dollars = dollarsOf(typed);
	if (dollars === undefined)
		return refused(
			context,
			"budget",
			`a cap is dollars, 0 or more: not ${typed}`,
			[CAP_LINE],
		);
	const ok =
		typeof request.flags.ok === "string" ? request.flags.ok.trim() : "";
	if (!ok)
		return refused(
			context,
			"budget",
			`a cap is the person's: --ok '<their words>' quotes them\nask: gbench budget ${typed.replace(/^\$/, "")} --ok '<their words>'`,
			[],
		);
	setCap(context.records, dollars, ok, new Date().toISOString());
	const shown = shownAnswer(context);
	// store-capture §15 step 4b: what the cap unblocks, the experiment the last dry run held back
	const [waiting] = context.records.setups
		.list()
		.filter(({ done }) => done >= 3);
	return waiting
		? {
				...shown,
				next: [gbenchLine("start", pathFromCaller(context, waiting.path))],
			}
		: shown;
}
