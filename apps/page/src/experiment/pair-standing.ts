// How far each pair is until it is answered, said by itself: being replayed, next, in, with the judges, or waiting for one
// (runs-cases-waves#D36, #D37).
import type { OverviewExperiment, PairRow } from "@graph-bench/contracts";

/** A pair the comparison read has none of: judged since, on questions changed. */
export const ON_LATER_RUBRIC = "judged on the later rubric";

export type PairStanding =
	| typeof ON_LATER_RUBRIC
	| "not replayed yet"
	| "next in this wave"
	| "replaying"
	| "1 of 2 in"
	| "in, not judged"
	| "1 of 2 judged"
	| "with the judges"
	| "waiting for a judge";

interface WhatGoesOn {
	now: OverviewExperiment["now"];
	/** The two sides: what a version is read against, and the version its pairs are of. */
	a: string;
	b: string;
	/** The cases the line at work runs. */
	inRound?: readonly string[] | undefined;
}

function standingOf(
	row: PairRow,
	/** Its replays, by their place in their case, from 1. */
	replays: readonly number[],
	{ now, a, b, inRound = [] }: WhatGoesOn,
): PairStanding {
	if (row.onLaterRubric) return ON_LATER_RUBRIC;
	// what its rows say adds up to the line's own count (runs-cases-waves#D39)
	if (row.oneOfTwo) return `1 of 2 ${row.oneOfTwo}`;
	const its = now?.replays?.filter(
		(each) => each.case === row.case && replays.includes(each.replay),
	);
	const isAt = (is: "running" | "to judge") =>
		its?.some(
			// the replay it stands beside is of the pair too, its own judging is not
			(each) =>
				each.is === is &&
				(each.on === b || (is === "running" && each.on === a)),
		);
	if (isAt("running")) return "replaying";
	if (row.toReplay)
		return !row.replays && inRound.includes(row.case)
			? "next in this wave"
			: "not replayed yet";
	if (isAt("to judge"))
		return now?.what === "judging" ? "with the judges" : "waiting for a judge";
	return "in, not judged";
}

/** The replays each pair is of, by its id: their places in their case, from 1. Of every pair there is, shown or not. */
export const replayPlacesOf = (
	pairs: readonly PairRow[],
): ReadonlyMap<string, readonly number[]> =>
	new Map(
		Map.groupBy(pairs, (row) => row.case)
			.values()
			.flatMap((its) =>
				its.map((row, at): [string, readonly number[]] => [
					row.id,
					row.replays ?? [at + 1],
				]),
			),
	);

/** Each pair's by its id. */
export function pairStandingsOf(
	pairs: readonly PairRow[],
	goesOn: WhatGoesOn,
): ReadonlyMap<string, PairStanding> {
	const places = replayPlacesOf(pairs);
	return new Map(
		pairs.map((row): [string, PairStanding] => [
			row.id,
			standingOf(row, places.get(row.id) ?? [], goesOn),
		]),
	);
}
