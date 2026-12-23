// `gbench budget [<dollars> --ok '<their words>']` (node-replay#D17): the project's one spending cap, set in the
// person's words, no period; alone, the cap with what is spent and left, split by where it went.
import {
	budgetLineWordsOf,
	EXIT,
	spendKeptWordsOf,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { localTimeText } from "../lib/local-time";
import { dollarsOf, moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import { okRefusalOf } from "../lib/verb-table";
import { type Records, SPENT_ON_DROPPED_KEY } from "../records";
import { CAP_LINE, setCap, spendingOf } from "./spending-cap";

/** The brief's line (T116d): `budget: $3.20 left of $5.00`, or that none is set and so nothing paid is sent. */
export function budgetBriefLine(records: Records): string {
	const spending = spendingOf(records);
	return spending
		? `budget: ${moneyText(spending.left)} left of ${moneyText(spending.cap.dollars)} · ${spendKeptWordsOf(spending)}`
		: `budget: no cap set, nothing paid is sent: ${CAP_LINE}`;
}

function shownAnswer(context: VerbContext<Records>): VerbAnswer {
	const spending = spendingOf(context.records);
	if (!spending)
		return answerOf(
			context,
			"budget",
			// the page's corner says the same first words (sequential-testing#D16)
			`${budgetLineWordsOf({ spent: 0 }).words}: nothing paid is sent (an experiment's replays, a lab's changed sends, runs gbench starts) until the person sets one; free meanwhile: a lab's first 3 samples of its original context, and questions asked of a try (gbench resend --ask)`,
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
			// spent of the cap in the page corner's words (sequential-testing#D16), then what is left
			`${budgetLineWordsOf({ spent: spent.total, cap: cap.dollars }).words} · left ${moneyText(left)} · ${spendKeptWordsOf(spending)}`,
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
	const withoutOk = okRefusalOf("budget", request.args, request.flags);
	if (withoutOk)
		return refused(context, "budget", withoutOk.why, withoutOk.next);
	setCap(
		context.records,
		dollars,
		String(request.flags.ok).trim(),
		new Date().toISOString(),
	);
	return { ...shownAnswer(context), next: unblockedNext(context) };
}

/**
 * What a cap set unblocks (V1-53): the running experiment, where it is at; else the experiment the last dry run held
 * back (store-capture §15 step 4b); else the bench's start.
 */
function unblockedNext(context: VerbContext<Records>): string[] {
	const running = context.records.experiments.running();
	if (running) return [gbenchLine("show", `exp:${running.n}`)];
	const [waiting] = context.records.setups
		.list()
		.filter(({ done }) => done >= 3);
	return waiting
		? [gbenchLine("start", pathFromCaller(context, waiting.path))]
		: ["gbench"];
}
