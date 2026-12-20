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
 * The pairs judged: on each case both versions have, the k-th sample of one beside the k-th of the other. A version against
 * itself (a self-check) pairs its own samples two by two, so a case needs two.
 */
export function drawnPairs(
	a: readonly SampleRecord[],
	b: readonly SampleRecord[],
	isSelfCheck: boolean,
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
	return pairs
		.sort(([one], [other]) => one.localeCompare(other))
		.map(([of, first, second], at) => ({
			id: `p${at + 1}`,
			case: of,
			a: first.id,
			b: second.id,
		}));
}
