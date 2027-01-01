// What the page's poll says of the records (recording#D7): the selector's fields of the newest runs, the Activity's end,
// the recording, the day's spend, how many experiments, the banner. Stored rows only: nothing computed per run.
import type { ExperimentsDropped, InstanceState } from "@graph-bench/contracts";
import { daysBeforeOf, spendingOf, spendLogOf } from "../cost/reading";
import { ExperimentReading } from "../experiment/reading";
import { FeedbackReading } from "../feedback/reading";
import { activityTail } from "../instance/reading";
import { benchHomeOf, isOwnHome } from "../lib/bench-home";
import { homeHubUrlOf } from "../lib/home-hub";
import { switchOf } from "../recording/reading";
import { EXPERIMENTS_DROPPED_KEY, type RecordsReader } from "../records/reader";
import { RunReading } from "../runs/reading";

function homeField(): Pick<InstanceState, "home" | "hub"> {
	const home = benchHomeOf();
	const hub = homeHubUrlOf(home);
	return { ...(isOwnHome(home) ? {} : { home }), ...(hub ? { hub } : {}) };
}

/** T56, T151b: the banner's notices of the last day, every poll's: the CLI's line is never taken here. */
function gatheredField(
	records: RecordsReader,
): Pick<InstanceState, "gathered"> {
	const gathered = records.recentSaidOnce();
	return gathered.length ? { gathered } : {};
}

/** The rail's count of experiments, the list's lines; absent while there is none. */
function experimentsField(
	records: RecordsReader,
): Pick<InstanceState, "experiments"> {
	const count = ExperimentReading.lineCount(records);
	const dropped = droppedOf(records.meta.get(EXPERIMENTS_DROPPED_KEY));
	return count || dropped
		? { experiments: { count, ...(dropped ? { dropped } : {}) } }
		: {};
}

/** The rail's count of open notes; absent while there is none. */
function feedbackField(): Pick<InstanceState, "feedback"> {
	const open = FeedbackReading.openCount();
	return open ? { feedback: { open } } : {};
}

/** The last drop of older experiments, as the upgrade kept it; none when it did not, or it does not read. */
function droppedOf(kept: string | undefined): ExperimentsDropped | undefined {
	if (!kept) return undefined;
	try {
		return JSON.parse(kept) as ExperimentsDropped;
	} catch {
		return undefined;
	}
}

/** The cap's spend (node-replay#D17): sums in the database, an ended run's dollars read once. */
function spendingField(
	records: RecordsReader,
): Pick<InstanceState, "spending"> {
	const spending = spendingOf(records);
	return spending
		? {
				spending: {
					...spending,
					log: spendLogOf(records, spending.spent),
					daysBefore: daysBeforeOf(records),
				},
			}
		: {};
}

export const recordedStateOf = (
	records: RecordsReader,
): Pick<
	InstanceState,
	| "home"
	| "hub"
	| "runs"
	| "activity"
	| "recording"
	| "spending"
	| "experiments"
	| "feedback"
	| "gathered"
> => ({
	...homeField(),
	runs: RunReading.listed(records),
	activity: activityTail(records),
	recording: switchOf(records),
	...spendingField(records),
	...experimentsField(records),
	...feedbackField(),
	...gatheredField(records),
});
