// What a version was asked to run on, line after line: each line that adds cases or replays is a wave. A case is brought to
// the most replays any wave asks of it, and all of them add up. The original runs on whatever is judged against it.
import type { WaveCase } from "@graph-bench/contracts";
import {
	type ExperimentSetup,
	isListedIn,
	listedIn,
	type Wave,
} from "../../records/reader";

type Asking = Pick<ExperimentSetup, "asked" | "versions" | "file">;

/** By case, how many replays these waves bring it to. */
export function wantedIn(waves: readonly Wave[]): Map<string, number> {
	const wanted = new Map<string, number>();
	for (const { cases, replays } of waves)
		for (const name of cases)
			wanted.set(name, Math.max(replays, wanted.get(name) ?? 0));
	return wanted;
}

/** These waves on the cases the file lists: one taken out counts nowhere, and counts again when its line comes back. */
function onList(
	{ file }: Pick<Asking, "file">,
	waves: readonly Wave[] = [],
): Wave[] {
	const isListed = isListedIn(file.read);
	return waves.map((wave) => ({
		...wave,
		cases: wave.cases.filter(isListed),
	}));
}

export const wavesOf = (
	setup: Pick<Asking, "asked" | "file">,
	version: string,
): Wave[] => onList(setup, setup.asked?.[version]?.waves);

/** Every version's waves, in the order they were asked. */
const wavesInOrder = (setup: Pick<Asking, "asked" | "file">): Wave[] =>
	Object.keys(setup.asked ?? {})
		.flatMap((version) => wavesOf(setup, version))
		.sort((one, other) => one.at.localeCompare(other.at));

/** The cases an experiment's versions were asked to run on so far, in the order they were drawn: those that only confirm one aside. */
export const casesDrawn = (setup: Pick<Asking, "asked" | "file">): string[] => [
	...new Set(wavesInOrder(setup).flatMap(({ cases }) => cases)),
];

/** Those asked of a version other than the original, drawn or picked by name (runs-cases-waves#D5): its own runs leave a case new to them. */
export const casesOfVersions = ({
	asked,
	versions,
	file,
}: Asking): string[] => {
	const [original = ""] = versions;
	const { [original]: _, ...others } = asked ?? {};
	return casesDrawn({ asked: others, file });
};

/** Those an experiment's versions ran on, worked on and then to confirm one. */
export const casesUsed = (setup: Asking): string[] => [
	...new Set([
		...casesDrawn(setup),
		...setup.versions.flatMap((each) => [...confirmingOn(setup, each).keys()]),
	]),
];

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
		.flatMap((each) => onList(setup, setup.asked?.[each]?.confirm))
		.sort((one, other) => one.at.localeCompare(other.at));

/** What each wave added: its cases, each with the replays it had before and those it was brought to. */
export const addedByWave = (setup: Asking, version: string): WaveCase[][] =>
	addedIn(wavesRunBy(setup, version), pickedOf(setup, version));

/** The same on the cases that confirm a version. */
export const confirmedByWave = (setup: Asking, version: string): WaveCase[][] =>
	addedIn(confirmingWavesOf(setup, version), []);

/** Each wave's cases in the order the page shows them, the one its pairs are named in (runs-cases-waves#D4). */
export const wavesAsShown = (
	setup: Pick<Asking, "file">,
	waves: readonly WaveCase[][],
): WaveCase[][] =>
	waves.map((wave) => {
		const byName = new Map(wave.map((each) => [each.case, each]));
		return asListed(setup, [...byName.keys()]).flatMap(
			(name) => byName.get(name) ?? [],
		);
	});

/** These cases in the order the file lists them. */
export function asListed(
	{ file }: Pick<Asking, "file">,
	names: readonly string[],
): string[] {
	const placeOf = new Map(
		listedIn(file.read)?.map((name, at) => [name, at] as const),
	);
	return [...names].sort(
		(one, other) =>
			(placeOf.get(one) ?? placeOf.size) - (placeOf.get(other) ?? placeOf.size),
	);
}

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
 * The cases a version works on that were named by hand for it, before it drew them: one a count drew is not picked, whoever
 * named it before, nor one named after (runs-cases-waves#D43).
 */
export function pickedOf(setup: Asking, version: string): string[] {
	const named = firstTakenIn(
		wavesOf(setup, version).filter(({ picked }) => picked === true),
	);
	return [...firstTakenIn(wavesRunBy(setup, version))].flatMap(
		([name, takenAt]) => (named.get(name) === takenAt ? [name] : []),
	);
}
