// What a version was asked to run on, line after line: each line that adds cases or replays is a wave. A case is brought to
// the most replays any wave asks of it, and all of them add up. The original runs on whatever is judged against it.
import type { WaveCase } from "@graph-bench/contracts";
import type { ExperimentSetup, Wave } from "../records";

type Asking = Pick<ExperimentSetup, "asked" | "versions">;

/** By case, how many replays these waves bring it to. */
export function wantedIn(waves: readonly Wave[]): Map<string, number> {
	const wanted = new Map<string, number>();
	for (const { cases, replays } of waves)
		for (const name of cases)
			wanted.set(name, Math.max(replays, wanted.get(name) ?? 0));
	return wanted;
}

export const wavesOf = (
	setup: Pick<Asking, "asked">,
	version: string,
): Wave[] => setup.asked?.[version]?.waves ?? [];

/** Every version's waves, in the order they were asked. */
const wavesInOrder = ({ asked = {} }: Pick<Asking, "asked">): Wave[] =>
	Object.values(asked)
		.flatMap(({ waves }) => waves)
		.sort((one, other) => one.at.localeCompare(other.at));

/** The cases an experiment's versions were asked to run on so far, in the order they were drawn: those that only confirm one aside. */
export const casesDrawn = (setup: Pick<Asking, "asked">): string[] => [
	...new Set(wavesInOrder(setup).flatMap(({ cases }) => cases)),
];

/** By case, how many replays a version is asked in all on the cases worked on. */
export function wantedOf(
	setup: Asking,
	version: string,
): ReadonlyMap<string, number> {
	const [original, ...others] = setup.versions;
	if (version !== original) return wantedIn(wavesOf(setup, version));
	return wantedIn([
		...wavesOf(setup, version),
		...others
			.filter((each) => !setup.asked?.[each]?.against)
			.flatMap((each) => wavesOf(setup, each)),
	]);
}

export const casesAskedOf = (setup: Asking, version: string): string[] => [
	...wantedOf(setup, version).keys(),
];

/** By case, how many replays confirm a version: on cases no version had run on. */
export const confirmingOn = (
	setup: Asking,
	version: string,
): ReadonlyMap<string, number> =>
	wantedIn(setup.asked?.[version]?.confirm ?? []);

/** What each wave added: its cases, each with the replays it had before and those it was brought to. */
export function addedByWave(setup: Asking, version: string): WaveCase[][] {
	const had = new Map<string, number>();
	return wavesOf(setup, version).flatMap(({ cases, replays }) => {
		const added = cases.flatMap((name): WaveCase[] => {
			const from = had.get(name) ?? 0;
			if (from >= replays) return [];
			had.set(name, replays);
			return [{ case: name, from, to: replays }];
		});
		return added.length ? [added] : [];
	});
}

/**
 * The cases of a version that came into the experiment by name, for whichever version it was: a count takes them
 * after, as it takes all those used, and they still say more of themselves than of the rest.
 */
export function pickedOf(setup: Asking, version: string): string[] {
	const isPicked = new Map<string, boolean>();
	for (const { cases, picked } of wavesInOrder(setup))
		for (const name of cases)
			if (!isPicked.has(name)) isPicked.set(name, picked === true);
	return casesAskedOf(setup, version).filter((name) => isPicked.get(name));
}
