// A version's replays beside those of what it is judged against, case by case: every pair a comparison of the two will have, those still to be
// replayed too, so that nothing moves from the first replay to the last answer.
import { Cases } from "../cases";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { originalIn, referenceOf } from "./experiment-state";
import { heldReplays } from "./held-replays";
import { comparisonOf } from "./standing-comparison";
import { casesDrawn, confirmingOn, pickedOf, wantedOf } from "./waves";

export interface ReplayPair {
	/** The one a comparison of them all gives it. */
	id: string;
	case: string;
	/** Each side's replay; none, it is still to come: the original's own have no other side. */
	a?: string;
	b?: string;
}

/** An experiment's cases, those worked on and then those that confirm a version. */
export const casesAsRecorded = ({ setup }: ExperimentRecord): string[] => [
	...new Set([
		...casesDrawn(setup),
		...setup.versions.flatMap((each) => [...confirmingOn(setup, each).keys()]),
	]),
];

export function replaysOf(
	records: Records,
	n: number,
	version: string,
):
	| {
			against: string;
			pairs: ReplayPair[];
			/** Those its verdict will count; the picked ones' when alone. */
			conversations: number;
			picked: string[];
	  }
	| undefined {
	const experiment = records.experiments.get(n);
	if (!experiment) return undefined;
	const { setup } = experiment;
	const held = heldReplays(records, experiment);
	const against = referenceOf(records, experiment, version);
	if (
		!setup.versions.includes(version) &&
		!held.some((each) => each.version === version)
	)
		return undefined;
	const isAlone = version === originalIn(records, experiment);
	const on = (name: string, side: string) =>
		held
			.filter((each) => each.caseName === name && each.version === side)
			.sort((one, other) => one.k - other.k);
	// the order a comparison has its cases in, and its pairs: the first replay of the one beside the first of the other
	const wanted = wantedOf(setup, version);
	const cases = Cases.named(records, [...wanted.keys()]).sort((one, other) =>
		one.name.localeCompare(other.name),
	);
	const pairs = cases
		.flatMap(({ name }) => {
			const sides = [on(name, against), on(name, version)] as const;
			const most = Math.max(
				wanted.get(name) ?? 0,
				Math.min(sides[0].length, sides[1].length),
			);
			const [a, b] = sides.map((its) => (at: number) => {
				// sent several at once: until all are in, each stands at its own number
				const found =
					its.length < most ? its.find(({ k }) => k === at + 1) : its[at];
				return found?.sampleId;
			});
			return Array.from({ length: most }, (_, at) => ({
				case: name,
				a: a?.(at),
				b: isAlone ? undefined : b?.(at),
			}));
		})
		.map(
			(each, at): ReplayPair => ({
				id: `p${at + 1}`,
				case: each.case,
				...(each.a ? { a: each.a } : {}),
				...(each.b ? { b: each.b } : {}),
			}),
		);
	const picked = pickedOf(setup, version);
	const counted = cases.filter(({ name }) => !picked.includes(name));
	return {
		against,
		pairs,
		conversations: Cases.countedOf(counted.length ? counted : cases).threads,
		picked,
	};
}

/** The pairs a version was asked since its last judged comparison was drawn, a later wave still being replayed: none of them in it. */
export function pairsSince(
	records: Records,
	{ setup }: ComparisonRecord,
): ReplayPair[] {
	const { experiment } = setup;
	const own = records.experiments.get(experiment);
	const replays = own && replaysOf(records, experiment, setup.b);
	if (!own || !replays || setup.isConfirming) return [];
	if (
		replays.against !== setup.a ||
		comparisonOf(records, own, setup.a, setup.b)?.setup.rubric !== setup.rubric
	)
		return [];
	const drawn = Map.groupBy(setup.pairs, (each) => each.case);
	return [...Map.groupBy(replays.pairs, (each) => each.case)]
		.flatMap(([name, pairs]) => pairs.slice(drawn.get(name)?.length ?? 0))
		.map((each, at) => ({ ...each, id: `w${at + 1}` }));
}
