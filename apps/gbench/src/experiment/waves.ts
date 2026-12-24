// What a version was asked to run on, line after line: each line that adds cases or replays is a wave. A case is brought to
// the most replays any wave asks of it, and all of them add up. The original runs on whatever is judged against it.
import type { WaveCase } from "@graph-bench/contracts";
import { Cases } from "../cases";
import type { ExperimentSetup, Records, Wave } from "../records";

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

/** Those asked of a version other than the original, drawn or picked by name (runs-cases-waves#D5): its own runs leave a case new to them. */
export const casesOfVersions = ({ asked, versions }: Asking): string[] => {
	const [original = ""] = versions;
	const { [original]: _, ...others } = asked ?? {};
	return casesDrawn({ asked: others });
};

/** Those an experiment's versions ran on, worked on and then to confirm one. */
export const casesUsed = (setup: Asking): string[] => [
	...new Set([
		...casesDrawn(setup),
		...setup.versions.flatMap((each) => [...confirmingOn(setup, each).keys()]),
	]),
];

/** The cases a count drew and those named by hand, on any version's line, each in the order they were asked. */
export function casesByHow(setup: Pick<Asking, "asked">): {
	drawn: string[];
	named: string[];
} {
	const { drawn = [], named = [] } = Object.groupBy(
		wavesInOrder(setup),
		({ picked }) => (picked ? "named" : "drawn"),
	);
	const of = (waves: readonly Wave[]) => [
		...new Set(waves.flatMap(({ cases }) => cases)),
	];
	return { drawn: of(drawn), named: of(named) };
}

/** The waves a version runs on, in the order they were asked: its own, and, the original, those of whatever is judged against it. */
function wavesRunBy(setup: Asking, version: string): Wave[] {
	const [original, ...others] = setup.versions;
	if (version !== original) return wavesOf(setup, version);
	return [version, ...others.filter((each) => !setup.asked?.[each]?.against)]
		.flatMap((each) => wavesOf(setup, each))
		.sort((one, other) => one.at.localeCompare(other.at));
}

/** By case, how many replays a version is asked in all on the cases worked on. */
export const wantedOf = (
	setup: Asking,
	version: string,
): ReadonlyMap<string, number> => wantedIn(wavesRunBy(setup, version));

export const casesAskedOf = (setup: Asking, version: string): string[] => [
	...wantedOf(setup, version).keys(),
];

/** By case, how many replays confirm a version, on cases no version had run on; of the original, those of all it confirms. */
export const confirmingOn = (
	setup: Asking,
	version: string,
): ReadonlyMap<string, number> => wantedIn(confirmingWavesOf(setup, version));

const confirmingWavesOf = (setup: Asking, version: string): Wave[] =>
	(version === setup.versions[0] ? setup.versions : [version])
		.flatMap((each) => setup.asked?.[each]?.confirm ?? [])
		.sort((one, other) => one.at.localeCompare(other.at));

/** What each wave added: its cases, each with the replays it had before and those it was brought to. */
export const addedByWave = (setup: Asking, version: string): WaveCase[][] =>
	addedIn(wavesRunBy(setup, version), pickedOf(setup, version));

/** The same on the cases that confirm a version. */
export const confirmedByWave = (setup: Asking, version: string): WaveCase[][] =>
	addedIn(confirmingWavesOf(setup, version), []);

/** Each wave's cases in the order the page shows them, the one its pairs are named in (runs-cases-waves#D4). */
export const wavesAsShown = (
	records: Records,
	waves: readonly WaveCase[][],
): WaveCase[][] =>
	waves.map((wave) => {
		const byName = new Map(wave.map((each) => [each.case, each]));
		return Cases.asRecorded(records, [...byName.keys()]).flatMap(
			(name) => byName.get(name) ?? [],
		);
	});

function addedIn(
	waves: readonly Wave[],
	picked: readonly string[],
): WaveCase[][] {
	const had = new Map<string, number>();
	return waves.flatMap(({ cases, replays }) => {
		const added = cases.flatMap((name): WaveCase[] => {
			const from = had.get(name) ?? 0;
			if (from >= replays) return [];
			had.set(name, replays);
			return [
				{
					case: name,
					from,
					to: replays,
					...(picked.includes(name) ? { picked: true as const } : {}),
				},
			];
		});
		return added.length ? [added] : [];
	});
}

/** By case, when these waves first took it. */
const firstTakenIn = (waves: readonly Wave[]): Map<string, string> =>
	waves.reduce((first, { at, cases }) => {
		for (const name of cases)
			if (at < (first.get(name) ?? "\uffff")) first.set(name, at);
		return first;
	}, new Map<string, string>());

/**
 * The cases a version works on and that no verdict of it counts: named, on any version's line, before this one drew them.
 * One it had drawn before it was named still counts: naming a loss never erases it (runs-cases-waves#D5).
 */
export function pickedOf(setup: Asking, version: string): string[] {
	const named = firstTakenIn(
		wavesInOrder(setup).filter(({ picked }) => picked === true),
	);
	return [...firstTakenIn(wavesRunBy(setup, version))].flatMap(
		([name, drawnAt]) => {
			const namedAt = named.get(name);
			return namedAt !== undefined && namedAt <= drawnAt ? [name] : [];
		},
	);
}
