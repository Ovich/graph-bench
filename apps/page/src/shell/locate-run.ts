// A run named from elsewhere (an old link, the CLI's words, Activity) in the time it was: the outermost run that holds it
// says which day, and which runs must be asked for so that the page lists it.
import type { RangeAnswer, RunDetail } from "@graph-bench/contracts";
import type { GraphPlace } from "../attention";
import { type JsonReading, readJson } from "../lib/read-json";
import { runPathOf } from "../lib/run-address";
import { boundsOf, dayRangeOf, isIn, rangeReaching } from "../runs";
import type { RunsAsked } from "./history-place";

/** The outermost run: when it started, on which thread. */
export type RunHolder = Pick<RunDetail, "graphId" | "threadId" | "startedAt">;

/** A run called by one called by another, so deep at most: a wrong link between runs ends. */
const DEEPEST = 20;

export async function locateRun(
	place: Pick<GraphPlace, "graphId"> & { run: string },
	read: (path: string) => Promise<JsonReading<RunDetail>> = readJson,
): Promise<{ holder: RunHolder } | { problem: string; isGone: boolean }> {
	let at = { graphId: place.graphId, name: place.run };
	for (let depth = 0; depth < DEEPEST; depth++) {
		const got = await read(runPathOf(at.graphId, at.name));
		if ("problem" in got) {
			const isGone = got.problem.startsWith("404");
			return {
				isGone,
				problem: isGone
					? `no run ${place.run} in ${place.graphId}`
					: `${place.graphId}/${place.run} could not be read: ${got.problem}`,
			};
		}
		if (!got.value.nestedIn) return { holder: got.value };
		at = got.value.nestedIn;
	}
	return { isGone: false, problem: `${place.run} is nested without an end` };
}

/** `<graph>/thread:<id>`: that thread's runs, in the day it had them all, else whenever they were. */
export async function locateThread(
	graphId: string,
	thread: string,
	read: (path: string) => Promise<JsonReading<RangeAnswer<never>>> = readJson,
): Promise<{ asked: RunsAsked } | { problem: string; isGone: boolean }> {
	const got = await read(
		`/api/range/runs?${new URLSearchParams({ from: new Date(0).toISOString(), graph: graphId, thread })}`,
	);
	if ("problem" in got)
		return {
			isGone: false,
			problem: `thread ${thread} could not be read: ${got.problem}`,
		};
	const { runs, earlier } = got.value;
	const [first, last] = [runs[0], runs.at(-1)];
	if (!first || !last)
		return { isGone: true, problem: `no thread ${thread} in ${graphId}` };
	const day = dayRangeOf(last.startedAt, new Date());
	const isOneDay = !earlier && isIn(first.startedAt, boundsOf(day, new Date()));
	return {
		asked: {
			range: isOneDay ? day : { when: "everything" },
			graphs: [],
			thread,
		},
	};
}

/** What is asked, changed only as far as it leaves the run out: the time that reaches it, every graph, every thread. */
export function askedHolding(
	asked: RunsAsked,
	graphId: string,
	holder: RunHolder,
	now: Date,
): RunsAsked {
	const { graphs, thread } = asked;
	const isInRange = isIn(holder.startedAt, boundsOf(asked.range, now));
	const isGraph =
		graphs.length === 0 ||
		graphs.includes(graphId) ||
		graphs.includes(holder.graphId);
	const isThread = !thread || thread === holder.threadId;
	if (isInRange && isGraph && isThread) return asked;
	return {
		range: isInRange
			? asked.range
			: rangeReaching(holder.startedAt, asked.range, now),
		graphs: isGraph ? graphs : [],
		...(thread && isThread && { thread }),
	};
}
