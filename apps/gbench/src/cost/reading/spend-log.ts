// What each day's money went on, a month at a time: a day's works, the dearest first (an experiment, a lab, a
// graph's runs `gbench run` started), each with its stretches, the newest first. Today's come to the day's spend: what no
// record is left of is one of its own.
import type {
	SpendDay,
	SpendMonth,
	SpendStretch,
	SpendWork,
} from "@graph-bench/contracts";
import { localDayOf, localMonthOf } from "../../lib/local-time";
import { plural } from "../../lib/plural";
import type { Pause } from "../../lib/work-slices";
import type { RecordsReader } from "../../records/reader";
import {
	readRunDollarsAhead,
	runDollarsSince,
	spendKept,
	spentToday,
} from "./day-spending";

/** Spent so far apart, the same work is another line. */
const APART_MS = 10 * 60_000;
/** Under what a cent rounds to, a rest is the sums' own rounding. */
const NOTHING = 0.0005;

interface Spend {
	at: number;
	dollars: number;
	kind: "experiment" | "lab" | "run";
	/** The experiment's number, the lab's name, the graph. */
	of: string;
	/** Its version, or its run. */
	part?: string;
}

/** One stretch of the same work: when its last send went, how many. */
interface Stretch extends Spend {
	count: number;
}

/** Sends in order of time, those of the same work put together while no more than ten minutes lie between two. */
function stretchesOf(spends: Spend[]): Stretch[] {
	const last = new Map<string, Stretch>();
	const stretches: Stretch[] = [];
	for (const spend of spends.toSorted((a, b) => a.at - b.at)) {
		// a graph's runs together whatever their names
		const key = [
			spend.kind,
			spend.of,
			spend.kind === "run" ? "" : spend.part,
		].join("\n");
		const open = last.get(key);
		if (open && spend.at - open.at <= APART_MS) {
			open.at = spend.at;
			open.dollars += spend.dollars;
			open.count += 1;
			open.part = spend.part;
			continue;
		}
		const stretch = { ...spend, count: 1 };
		last.set(key, stretch);
		stretches.push(stretch);
	}
	return stretches.toSorted((a, b) => b.at - a.at);
}

/** How long a run's dollars may still be worked out again: the bench keeps them in the records meanwhile. */
const KEPT_WITHIN_DAYS = 7;
/** More labs than these in a day are one work, each a line of it. */
const LABS_APART = 3;
/** More versions than these are counted, not named. */
const VERSIONS_NAMED = 4;

function spendsSince(records: RecordsReader, since: string): Spend[] {
	return [
		...records.samples.costsSince(since).map(
			({ at, cost, experiment, version }): Spend => ({
				at: Date.parse(at),
				dollars: cost,
				kind: "experiment",
				of: experiment === null ? "" : String(experiment),
				part: version,
			}),
		),
		...records.tries.costsSince(Date.parse(since)).map(
			({ at, cost, lab }): Spend => ({
				at,
				dollars: cost,
				kind: "lab",
				of: lab,
			}),
		),
		...runDollarsSince(records, since).map(
			({ run, dollars }): Spend => ({
				at: Date.parse(run.startedAt),
				dollars,
				kind: "run",
				of: run.graphId,
				part: run.name,
			}),
		),
	].filter(({ dollars }) => dollars > 0);
}

const sumOf = (each: { dollars: number }[]) =>
	each.reduce((sum, { dollars }) => sum + dollars, 0);

/** `original, v1, v2`, or how many. */
function versionsOf(stretches: Stretch[]): string {
	const named = [...new Set(stretches.map(({ part = "" }) => part))];
	return named.length > VERSIONS_NAMED
		? plural(named.length, "version")
		: named
				.sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
				.join(", ");
}

/** One work of a day, from its stretches, the newest first. */
function workOf(records: RecordsReader, stretches: Stretch[]): SpendWork {
	const [{ kind, of, part = "" }] = stretches as [Stretch];
	const count = stretches.reduce((sum, each) => sum + each.count, 0);
	const its = (
		name: string,
		what: string,
		stretchOf: (each: Stretch) => string,
	): SpendWork => ({
		kind,
		name,
		what,
		dollars: sumOf(stretches),
		log: stretches.map(
			(each): SpendStretch => ({
				at: new Date(each.at).toISOString(),
				what: stretchOf(each),
				dollars: each.dollars,
			}),
		),
	});
	const runs = (each: { count: number; part?: string }) =>
		each.count === 1 ? `run ${each.part}` : plural(each.count, "run");
	if (kind === "lab")
		return its(of, `lab:${of} · ${plural(count, "send")}`, (each) =>
			plural(each.count, "send"),
		);
	if (kind === "run") return its(of, runs({ count, part }), runs);
	return its(
		// as it is named now, renamed since or not
		of
			? (records.experiments.get(Number(of))?.question ?? `exp:${of}`)
			: "A look at one case",
		[of && `exp:${of}`, versionsOf(stretches), plural(count, "replay")]
			.filter(Boolean)
			.join(" · "),
		(each) => `${each.part} · ${plural(each.count, "replay")}`,
	);
}

/** A day's many labs, a few cents each, as one work: they would hide the rest. */
function labsTogether(works: SpendWork[]): SpendWork[] {
	const labs = works.filter(({ kind }) => kind === "lab");
	if (labs.length <= LABS_APART) return works;
	return [
		...works.filter(({ kind }) => kind !== "lab"),
		{
			kind: "lab",
			name: plural(labs.length, "call lab"),
			what: "what each cost is inside",
			dollars: sumOf(labs),
			log: labs
				.flatMap(({ what, dollars, log: [last] }) =>
					last ? [{ at: last.at, what, dollars }] : [],
				)
				.toSorted((a, b) => b.dollars - a.dollars),
		},
	];
}

/** A month's days that cost something, the newest first. */
function daysOf(records: RecordsReader, month: string): SpendDay[] {
	const since = monthStart(month);
	const kept = spendKept(
		records,
		`spending, day by day, ${month}`,
		() =>
			[
				...Map.groupBy(
					spendsSince(records, since).filter(
						({ at }) => localMonthOf(new Date(at)) === month,
					),
					({ at }) => localDayOf(new Date(at)).startedAt,
				),
			].map(([day, spends]) => ({
				day,
				works: [
					...Map.groupBy(stretchesOf(spends), ({ kind, of }) =>
						[kind, of].join("\n"),
					).values(),
				],
			})),
		since,
	);
	const { startedAt: today } = records.today();
	const days = new Map(
		kept.map(({ day, works }) => [
			day,
			labsTogether(works.map((each) => workOf(records, each))),
		]),
	);
	const worksToday = days.get(today) ?? [];
	const rest = spentToday(records).total - sumOf(worksToday);
	if (rest > NOTHING && month === monthNow(records))
		days.set(today, [
			...worksToday,
			{
				kind: "unkept",
				name: "No longer in the records",
				what: "deleted since, or never answered",
				dollars: rest,
				log: [],
			},
		]);
	return [...days]
		.map(([day, works]) => ({
			day,
			dollars: sumOf(works),
			works: works.toSorted((a, b) => b.dollars - a.dollars),
		}))
		.toSorted((a, b) => b.day.localeCompare(a.day));
}

/** One month of the project's spending: the one under way unless another is asked. */
export function spendMonthOf(
	records: RecordsReader,
	month = monthNow(records),
): SpendMonth {
	const days = daysOf(records, month);
	return {
		month,
		months: monthsSince(records.firstSpentMs(), month, monthNow(records)),
		dollars: sumOf(days),
		days,
	};
}

/** Every month from the first spent in, or the one asked when it is before it, to the one under way or asked. */
function monthsSince(
	firstMs: number | undefined,
	asked: string,
	now: string,
): string[] {
	const first = firstMs === undefined ? now : localMonthOf(new Date(firstMs));
	const [from = now] = [first, asked, now].sort();
	const until = asked > now ? asked : now;
	const months = [from];
	while ((months.at(-1) as string) < until) {
		const next = new Date(monthStart(months.at(-1) as string));
		next.setMonth(next.getMonth() + 1);
		months.push(localMonthOf(next));
	}
	return months;
}

/** `2026-12`; anything else names no month. */
export const isMonth = (text: string): boolean =>
	/^\d{4}-(?:0[1-9]|1[0-2])$/.test(text);

/** The month under way. */
export const monthNow = (records: Pick<RecordsReader, "today">): string =>
	localMonthOf(new Date(records.today().startedAt));

const monthStart = (month: string): string => {
	const [year, nth] = month.split("-").map(Number) as [number, number];
	return new Date(year, nth - 1, 1).toISOString();
};

/** No run older than that is asked for its dollars again, to be kept. */
export function keptDollarsSince(
	records: Pick<RecordsReader, "today">,
): string {
	const back = new Date(records.today().startedAt);
	back.setDate(back.getDate() - KEPT_WITHIN_DAYS);
	return back.toISOString();
}

/** What the day's spend, or a month's, is read from, a slice at a time: `spendingOf` and `spendMonthOf` are at once after it. */
export const readSpendAhead = (
	records: RecordsReader,
	pause: Pause,
	month?: string,
): Promise<void> =>
	readRunDollarsAhead(
		records,
		month ? monthStart(month) : records.today().startedAt,
		pause,
	);
