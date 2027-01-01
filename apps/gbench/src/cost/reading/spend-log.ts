// What today's money went on, the newest first: an experiment's version, a lab, runs `gbench run` started, each stretch of
// work one line. The lines come to the day's spend: what no record is left of is one of its own. Then the days before it.
import type { ProjectSpending, SpendEntry } from "@graph-bench/contracts";
import { localDayOf } from "../../lib/local-time";
import { plural } from "../../lib/plural";
import type { Pause } from "../../lib/work-slices";
import type { RecordsReader } from "../../records/reader";
import {
	readRunDollarsAhead,
	runDollarsSince,
	spendKept,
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

/** How far back the days before are told. */
const DAYS_BACK = 7;

function spendsToday(records: RecordsReader): Spend[] {
	const { startedAt: since } = records.today();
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

const entryOf = (
	records: RecordsReader,
	{ at, dollars, kind, of, part = "", count }: Stretch,
): SpendEntry => {
	const its = { at: new Date(at).toISOString(), dollars, kind };
	if (kind === "lab")
		return { ...its, name: of, what: `lab:${of} · ${plural(count, "send")}` };
	if (kind === "run")
		return {
			...its,
			name: of,
			what: count === 1 ? `run ${part}` : plural(count, "run"),
		};
	const replays = `${part} · ${plural(count, "replay")}`;
	return of
		? {
				...its,
				// as it is named now, renamed since or not
				name: records.experiments.get(Number(of))?.question ?? `exp:${of}`,
				what: `exp:${of} · ${replays}`,
			}
		: { ...its, name: "A look at one case", what: replays };
};

/** The day's lines, which come to `spent`. */
export function spendLogOf(
	records: RecordsReader,
	spent: ProjectSpending["spent"],
): SpendEntry[] {
	const stretches = spendKept(records, "spending, line by line", () =>
		stretchesOf(spendsToday(records)),
	);
	const rest =
		spent.total - stretches.reduce((sum, { dollars }) => sum + dollars, 0);
	return [
		...stretches.map((each) => entryOf(records, each)),
		...(rest > NOTHING
			? [
					{
						dollars: rest,
						kind: "unkept" as const,
						name: "No longer in the records",
						what: "deleted since, or never answered",
					},
				]
			: []),
	];
}

/** When the oldest of the days before began: no run older than that is asked for its dollars. */
export function daysBeforeSince(records: Pick<RecordsReader, "today">): string {
	const back = new Date(records.today().startedAt);
	back.setDate(back.getDate() - DAYS_BACK);
	return back.toISOString();
}

/** What the day's spend and the days' before it are read from, a slice at a time: `spendingOf` is at once after it. */
export const readSpendAhead = (
	records: RecordsReader,
	pause: Pause,
): Promise<void> =>
	readRunDollarsAhead(records, daysBeforeSince(records), pause);

/** What each of the last days cost, today aside: a day's count starts from nothing, its money stays told. */
export function daysBeforeOf(
	records: RecordsReader,
): NonNullable<ProjectSpending["daysBefore"]> {
	const { startedAt } = records.today();
	const since = daysBeforeSince(records);
	const read = () => {
		const days = new Map<string, number>();
		for (const { at, cost } of [
			...records.samples.dollarsSince(since),
			...records.tries.costsSince(Date.parse(since)),
			...runDollarsSince(records, since).map(({ run, dollars }) => ({
				at: run.startedAt,
				cost: dollars,
			})),
		]) {
			const day = localDayOf(new Date(at)).startedAt;
			if (cost && day < startedAt) days.set(day, (days.get(day) ?? 0) + cost);
		}
		return [...days]
			.map(([day, dollars]) => ({ day, dollars }))
			.toSorted((a, b) => b.day.localeCompare(a.day));
	};
	return spendKept(records, "spending, the days before", read, since);
}
