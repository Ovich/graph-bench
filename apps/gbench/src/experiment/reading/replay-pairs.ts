// A version's replays beside those of what it is judged against, case by case: every pair a comparison of the two will have, those still to be
// replayed too, so that nothing moves from the first replay to the last answer.
import { CasesReading } from "../../cases/reading";
import { pairNamesOf } from "../../compare/reading";
import {
	type ComparisonRecord,
	type RecordsReader,
	withStopped,
} from "../../records/reader";
import { originalIn, referenceOf } from "./experiment-state";
import { heldReplays } from "./held-replays";
import { isJudged } from "./standing-comparison";
import {
	addedByWave,
	confirmedByWave,
	confirmingOn,
	pickedOf,
	wantedOf,
	wavesAsShown,
} from "./waves";

export interface ReplayPair {
	/** The one a comparison of them all gives it. */
	id: string;
	case: string;
	/** Each side's replay; none, it is still to come: the original's own have no other side. */
	a?: string;
	b?: string;
	/** Asked since a comparison was drawn, and judged in a later one, on other questions. */
	onLaterRubric?: true;
}

export function replaysOf(
	records: RecordsReader,
	n: number,
	version: string,
	/** Those that confirm it, in place of those it is worked on. */
	isConfirming = false,
):
	| {
			against: string;
			pairs: ReplayPair[];
			/** Those its verdict will count. */
			conversations: number;
			picked: string[];
	  }
	| undefined {
	const record = records.experiments.get(n);
	if (!record) return undefined;
	const experiment = withStopped(record);
	const { setup } = experiment;
	const held = heldReplays(records, experiment);
	const against = isConfirming
		? originalIn(records, experiment)
		: referenceOf(records, experiment, version);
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
	const wanted = (isConfirming ? confirmingOn : wantedOf)(setup, version);
	const cases = CasesReading.named(records, n, [...wanted.keys()]).sort(
		(one, other) => one.name.localeCompare(other.name),
	);
	const byWave = isConfirming ? confirmedByWave : addedByWave;
	const nameOf = pairNamesOf(wavesAsShown(setup, byWave(setup, version)));
	const pairs = cases
		.flatMap(({ name }) => {
			const sides = [on(name, against), on(name, version)] as const;
			const asked = wanted.get(name) ?? 0;
			// what was replayed of it for another list since is none of a final check's
			const most = isConfirming
				? asked
				: Math.max(asked, Math.min(sides[0].length, sides[1].length));
			const [a, b] = sides.map((its) => (at: number) => {
				// sent several at once: until all are in, each stands at its own number
				const found =
					its.length < most ? its.find(({ k }) => k === at + 1) : its[at];
				return found?.sampleId;
			});
			return Array.from({ length: most }, (_, at) => ({
				id: nameOf(name, at),
				case: name,
				a: a?.(at),
				b: isAlone ? undefined : b?.(at),
			}));
		})
		.map(
			(each): ReplayPair => ({
				id: each.id,
				case: each.case,
				...(each.a ? { a: each.a } : {}),
				...(each.b ? { b: each.b } : {}),
			}),
		);
	const picked = isConfirming ? [] : pickedOf(setup, version);
	return {
		against,
		pairs,
		conversations: CasesReading.countedOf(cases).threads,
		picked,
	};
}

/** The pairs a version was asked since a comparison of it was drawn: none of them in it. A later one judged on other
 * questions takes none of them away: a page may read this one still (F40). */
export function pairsSince(
	records: RecordsReader,
	{ n, setup }: ComparisonRecord,
): ReplayPair[] {
	const { experiment } = setup;
	const { isConfirming } = setup;
	const replays = replaysOf(records, experiment, setup.b, isConfirming);
	if (!replays || replays.against !== setup.a) return [];
	const later = records.comparisons
		.of(experiment)
		.filter(
			(each) =>
				each.n > n &&
				each.setup.a === setup.a &&
				each.setup.b === setup.b &&
				each.setup.isConfirming === isConfirming &&
				each.setup.rubric !== setup.rubric &&
				isJudged(records, each),
		);
	const isJudgedLater = ({ a, b }: ReplayPair) =>
		later.some((each) =>
			each.setup.pairs.some((pair) => pair.a === a && pair.b === b),
		);
	const drawn = Map.groupBy(setup.pairs, (each) => each.case);
	return [...Map.groupBy(replays.pairs, (each) => each.case)].flatMap(
		([name, pairs]) =>
			pairs
				.slice(drawn.get(name)?.length ?? 0)
				.map((pair) =>
					isJudgedLater(pair)
						? { ...pair, onLaterRubric: true as const }
						: pair,
				),
	);
}
