// The pairs a comparison judges: the same case, a sample of each version; and the name each keeps for good.
import type { WaveCase } from "@graph-bench/contracts";
import type {
	ComparisonSetup,
	DrawnPair,
	LeftAlone,
	SampleRecord,
} from "../../records/reader";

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

/** What each wave added, as far as a pair's name goes: its cases in the order they are shown. */
export type AskedByWave = readonly (readonly Pick<
	WaveCase,
	"case" | "from" | "to"
>[])[];

/**
 * A pair's name, by its case and its place in it from 0: numbered in the order they were asked, wave after wave, so one
 * asked later takes the next number and moves no other; within a wave, down its cases. One nobody asked for comes after them all.
 */
export function pairNamesOf(
	waves: AskedByWave,
	replaysPerPair: 1 | 2 = 1,
): (name: string, at: number) => string {
	const names = new Map<string, string>();
	const nameOf = (name: string, at: number): string => {
		const key = `${name}\n${at}`;
		const known = names.get(key) ?? `p${names.size + 1}`;
		names.set(key, known);
		return known;
	};
	const pairsIn = (replays: number) => Math.floor(replays / replaysPerPair);
	for (const wave of waves)
		for (const each of wave)
			for (let at = pairsIn(each.from); at < pairsIn(each.to); at++)
				nameOf(each.case, at);
	return nameOf;
}

/**
 * The pairs judged: on each case both versions have, the k-th sample of one beside the k-th of the other. A version against
 * itself (a self-check) pairs its own samples two by two, so a case needs two.
 */
export function drawnPairs(
	a: readonly SampleRecord[],
	b: readonly SampleRecord[],
	isSelfCheck: boolean,
	waves: AskedByWave = [],
): DrawnPair[] {
	const pairs: [string, number, SampleRecord, SampleRecord][] = [];
	const firsts = byCase(a);
	if (isSelfCheck)
		for (const [of, held] of firsts)
			for (let k = 0; k + 1 < held.length; k += 2)
				pairs.push([
					of,
					k / 2,
					held[k] as SampleRecord,
					held[k + 1] as SampleRecord,
				]);
	else
		for (const [of, others] of byCase(b)) {
			const held = firsts.get(of) ?? [];
			for (let k = 0; k < Math.min(held.length, others.length); k++)
				pairs.push([of, k, held[k] as SampleRecord, others[k] as SampleRecord]);
		}
	const nameOf = pairNamesOf(waves, isSelfCheck ? 2 : 1);
	return pairs
		.sort(([one], [other]) => one.localeCompare(other))
		.map(([of, at, first, second]) => ({
			id: nameOf(of, at),
			case: of,
			a: first.id,
			b: second.id,
		}));
}

/** What two by two leaves of a version's own samples: the last of a case that has an odd number of them. */
export const leftAloneOf = (samples: readonly SampleRecord[]): LeftAlone[] =>
	[...byCase(samples)].flatMap(([name, held]) => {
		const last = held.length % 2 ? held.at(-1) : undefined;
		return last ? [{ case: name, sample: last.id }] : [];
	});

/** One left alone as a pair with itself, which is how a question that reads one output at a time meets it. */
export const withItself = ({ case: name, sample }: LeftAlone): DrawnPair => ({
	id: sample,
	case: name,
	a: sample,
	b: sample,
});

/** All a comparison's judges read: its pairs, then those left alone. */
export const pairsRead = ({
	pairs,
	alone = [],
}: Pick<ComparisonSetup, "pairs" | "alone">): DrawnPair[] => [
	...pairs,
	...alone.map(withItself),
];
