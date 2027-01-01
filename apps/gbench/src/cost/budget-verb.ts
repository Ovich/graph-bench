// `gbench budget [<dollars>] [--extend <dollars>] --ok '<their words>'`: the project's daily budget and today's extension,
// in the person's words; alone, both with what today cost and what is left, split by where it went.
import {
	EXIT,
	untilText,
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
import type { Records } from "../records";
import { Versions } from "../versions";
import { setDailyBudget, setExtension } from "./daily-budget";
import { CAP_LINE, dayBudgetOf, oldBudgetWords } from "./reading/daily-budget";
import { budgetWords, spendingOf } from "./reading/day-spending";
import { isMonth, spendMonthOf } from "./reading/spend-log";
import { repriceSamples } from "./spending-cap";

/** What today went on, as many as an answer holds. */
const WORKS_MOST = 12;

/** The brief's line (T116d): `budget: $3.20 left today of $15.00`, or that none is set and so nothing paid is sent. */
export function budgetBriefLine(records: Records): string {
	const spending = spendingOf(records);
	return spending
		? `budget: ${moneyText(spending.left)} left today of ${budgetWords(spending)}`
		: `budget: none set, nothing paid is sent${oldBudgetWords(records)}: ${CAP_LINE}`;
}

function shownAnswer(context: VerbContext<Records>): VerbAnswer {
	repriceSamples(context.records);
	const spending = spendingOf(context.records);
	if (!spending)
		return answerOf(
			context,
			"budget",
			`no budget set${oldBudgetWords(context.records)}: nothing paid is sent (an experiment's replays, a lab's changed sends, runs gbench starts) until the person gives a daily one: propose the amount below; free meanwhile: a lab's first 3 samples of its original context, and questions asked of a try (gbench resend --ask)`,
			[CAP_LINE],
			EXIT.done,
			{ aDay: null },
		);
	const { aDay, extension, ok, extensionOk, spent, left, startsAgainAt } =
		spending;
	const { startedAt } = context.records.today();
	const estimated = context.records.samples.estimatedSince(startedAt);
	const unanswered = context.records.samples.unansweredSince(startedAt);
	const { month, months, dollars, days } = spendMonthOf(context.records);
	const works = days.find(({ day }) => day === startedAt)?.works ?? [];
	const before = days.filter(({ day }) => day !== startedAt);
	const inWords = (words: string | undefined) =>
		words === undefined ? "" : `: "${words}"`;
	return answerOf(
		context,
		"budget",
		[
			`today: spent ${moneyText(spent.total)} of ${budgetWords(spending)} · left ${moneyText(left)} · starts again at midnight, in ${untilText(startsAgainAt, context.clock().getTime())}`,
			`  experiments ${moneyText(spent.experiments)}${estimated ? ` (${moneyText(estimated)} estimated: calls answered without token counts)` : ""}${unanswered ? ` (${plural(unanswered, "call")} never answered, refused by the API or the run cut: not billed)` : ""} · labs ${moneyText(spent.labs)} · runs ${moneyText(spent.recordings)}`,
			`${moneyText(aDay)} a day${inWords(ok)}`,
			...(extension
				? [`${moneyText(extension)} more, today only${inWords(extensionOk)}`]
				: []),
			...(works.length ? ["what it went on, the dearest first:"] : []),
			...works
				.slice(0, WORKS_MOST)
				.map(
					({ dollars, name, what }) =>
						`  ${moneyText(dollars)}  ${name} · ${what}`,
				),
			...(works.length > WORKS_MOST
				? [`  and ${works.length - WORKS_MOST} more`]
				: []),
			...(before.length
				? [
						`this month ${moneyText(dollars)}, the days before: ${before.map(({ day, dollars }) => `${localTimeText(day).slice(0, 10)} ${moneyText(dollars)}`).join(" · ")}`,
					]
				: []),
			...(months.length > 1 ? [otherMonthsLine(months)] : []),
		].join("\n"),
		[],
		EXIT.done,
		{ ...spending, month, months, days },
	);
}

const otherMonthsLine = (months: string[]): string =>
	`a month day by day: gbench budget --month <yyyy-mm>, from ${months[0]}`;

/** `--month 2026-12`: each of its days, what it cost and what it went on. */
function monthAnswer(context: VerbContext<Records>, asked: string): VerbAnswer {
	if (!isMonth(asked))
		return refused(
			context,
			"budget",
			`a month is its year and number: not ${asked}`,
			["gbench budget --month <yyyy-mm>"],
		);
	const spent = spendMonthOf(context.records, asked);
	return answerOf(
		context,
		"budget",
		[
			spent.days.length
				? `${asked}: ${moneyText(spent.dollars)}, the newest day first`
				: `${asked}: nothing spent`,
			...spent.days.flatMap(({ day, dollars, works }) => [
				`  ${localTimeText(day).slice(0, 10)}  ${moneyText(dollars)}`,
				...works.map(
					(work) =>
						`    ${moneyText(work.dollars)}  ${work.name} · ${work.what}`,
				),
			]),
			...(spent.months.length > 1 ? [otherMonthsLine(spent.months)] : []),
		].join("\n"),
		[],
		EXIT.done,
		spent,
	);
}

export async function budgetVerb(
	context: VerbContext<Records>,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const { records } = context;
	const [typed] = request.args;
	const { extend, month } = request.flags;
	if (month !== undefined)
		return typed === undefined && extend === undefined
			? monthAnswer(context, String(month))
			: refused(context, "budget", "--month only shows: nothing changed", [
					CAP_LINE,
				]);
	if (typed === undefined && extend === undefined) return shownAnswer(context);
	const aDay = typed === undefined ? undefined : dollarsOf(typed);
	const more = extend === undefined ? undefined : dollarsOf(String(extend));
	for (const [asked, dollars] of [
		[typed, aDay],
		[extend, more],
	])
		if (asked !== undefined && dollars === undefined)
			return refused(
				context,
				"budget",
				`a budget is dollars, 0 or more: not ${asked}`,
				[CAP_LINE],
			);
	const withoutOk = okRefusalOf("budget", request.args, request.flags);
	if (withoutOk)
		return refused(context, "budget", withoutOk.why, withoutOk.next);
	if (aDay === undefined && !dayBudgetOf(records))
		return refused(
			context,
			"budget",
			"no daily budget to extend: the person gives one first",
			[CAP_LINE],
		);
	const ok = String(request.flags.ok).trim();
	const at = context.clock().toISOString();
	let writtenIn: string | undefined;
	if (aDay !== undefined) {
		try {
			writtenIn = Versions.writeDollarsADay(records.project.folder, aDay);
		} catch (error) {
			return refused(
				context,
				"budget",
				`nothing changed: ${(error as Error).message}`,
				[],
			);
		}
		setDailyBudget(records, aDay, ok, at);
	}
	if (more !== undefined) setExtension(records, more, ok, at);
	const shown = shownAnswer(context);
	return {
		...shown,
		text: writtenIn ? `${shown.text}\nwritten in ${writtenIn}` : shown.text,
		next: unblockedNext(context),
	};
}

/**
 * What a budget given unblocks (V1-53): the running experiment, where it is at; else the draft whose questions are
 * written (store-capture §15 step 4b); else the bench's start.
 */
function unblockedNext(context: VerbContext<Records>): string[] {
	const running = context.records.experiments.running();
	if (running) return [gbenchLine("show", `exp:${running.n}`)];
	const [waiting] = context.records.setups
		.list()
		.filter(({ done }) => done >= 2);
	return waiting
		? [gbenchLine("start", pathFromCaller(context, waiting.path))]
		: ["gbench"];
}
