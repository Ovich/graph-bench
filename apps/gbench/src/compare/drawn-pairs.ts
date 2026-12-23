// The pairs a comparison judges: the same case, a sample of each version.
import type { DrawnPair, SampleRecord } from "../records";

/** A sample's draw number, the `<k>` its id ends on. */
const drawOf = (sample: SampleRecord): number =>
	Number(sample.id.split("/").at(-1)) || 0;

const byCase = (samples: readonly SampleRecord[]) =>
	Map.groupBy(
		[...samples].sort(
			(one, other) =>
				drawOf(one) - drawOf(other) || one.id.localeCompare(other.id),
		),
		(sample) => sample.caseName,
	);

/**
 * Every pair a version's whole round will have, case by case in name order, `replays` a case (or as many as are drawn):
 * a wave's comparison names its pairs by their place there, so a pair keeps its id from the first replay to the result
 * (sequential-testing#D27), as the version's replays name it (`replaysOf`).
 */
export interface RoundPairPlaces {
	cases: readonly string[];
	replays: number;
}

/** Each pair's id: its place among those drawn, or, in a round in waves, its place in the whole round. */
function idsOf(
	drawn: readonly (readonly [string, ...unknown[]])[],
	places: RoundPairPlaces | undefined,
): string[] {
	if (!places) return drawn.map((_, at) => `p${at + 1}`);
	const drawnOn = Map.groupBy(drawn, ([of]) => of);
	const firstOf = new Map<string, number>();
	let next = 0;
	for (const name of [...new Set([...places.cases, ...drawnOn.keys()])].sort(
		(one, other) => one.localeCompare(other),
	)) {
		firstOf.set(name, next);
		next += Math.max(places.replays, drawnOn.get(name)?.length ?? 0);
	}
	const seen = new Map<string, number>();
	return drawn.map(([of]) => {
		const k = seen.get(of) ?? 0;
		seen.set(of, k + 1);
		return `p${(firstOf.get(of) ?? 0) + k + 1}`;
	});
}

/**
 * The pairs judged: on each case both versions have, the k-th sample of one beside the k-th of the other. A version against
 * itself (a self-check) pairs its own samples two by two, so a case needs two. `places`: named by their place in the
 * version's whole round.
 */
export function drawnPairs(
	a: readonly SampleRecord[],
	b: readonly SampleRecord[],
	isSelfCheck: boolean,
	places?: RoundPairPlaces,
): DrawnPair[] {
	const pairs: [string, SampleRecord, SampleRecord][] = [];
	const firsts = byCase(a);
	if (isSelfCheck)
		for (const [of, held] of firsts)
			for (let k = 0; k + 1 < held.length; k += 2)
				pairs.push([of, held[k] as SampleRecord, held[k + 1] as SampleRecord]);
	else
		for (const [of, others] of byCase(b)) {
			const held = firsts.get(of) ?? [];
			for (let k = 0; k < Math.min(held.length, others.length); k++)
				pairs.push([of, held[k] as SampleRecord, others[k] as SampleRecord]);
		}
	const sorted = pairs.sort(([one], [other]) => one.localeCompare(other));
	const ids = idsOf(sorted, places);
	return sorted.map(([of, first, second], at) => ({
		id: ids[at] as string,
		case: of,
		a: first.id,
		b: second.id,
	}));
}
