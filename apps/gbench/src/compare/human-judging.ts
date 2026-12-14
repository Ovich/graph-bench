// The human as a judge (the compare spec, second slice): pairs drawn by lot, shown with nothing that names a side, each pick
// kept at once, taken up again later. What they find stands beside the judges' numbers and is never in them.
import { randomBytes, randomInt } from "node:crypto";
import type {
	BlindAct,
	BlindJudging,
	Comparison,
	ComparisonDetail,
	DecisionBasis,
	ExperimentComparisons,
	HumanJudging,
	Side,
} from "@graph-bench/contracts";
import type { ExperimentContext } from "../experiment";
import type {
	ComparisonRecord,
	ComparisonSetup,
	ExperimentRecord,
	HumanPicks,
	PairRecord,
} from "../records";
import { comparisonsIn } from "./compare-overview";
import { comparisonDetail } from "./compare-reads";
import { addressOf, groupsOf, otherOf, shuffled } from "./compare-pairs";

/** As many as a human reads with care in one sitting; one a case. */
const PAIRS_ASKED = 12;

/** One pair a case, by lot; never one they have opened, or one that no judge had to read. */
function drawn(
	pairs: readonly PairRecord[],
	opened: readonly number[],
): HumanPicks {
	const open = shuffled(
		pairs.filter(
			(pair) => pair.file !== undefined && !opened.includes(pair.n),
		),
	);
	return {
		pairs: (groupsOf(open)[0] ?? []).slice(0, PAIRS_ASKED).map(({ n }) => ({
			n,
			id: randomBytes(6).toString("hex"),
			first: randomInt(2) ? "a" : "b",
		})),
	};
}

/** Both replies' translations, or none: one alone could tell them apart. */
export const translationsOf = (
	{ translations = {} }: ComparisonSetup,
	pair: PairRecord,
): Partial<Record<Side, string>> => {
	const [a, b] = [pair.a, pair.b].map((side) => translations[addressOf(side)]);
	return a && b ? { a, b } : {};
};

/** What they judge now; undefined when they do not. */
export function blindJudging(
	context: ExperimentContext,
	n: number,
): BlindJudging | undefined {
	const { comparisons } = context.records;
	const setup = comparisons.get(n)?.setup;
	if (!setup?.human || setup.human.finishedAt) return undefined;
	const pairs = new Map(comparisons.pairsOf(n).map((pair) => [pair.n, pair]));
	return {
		pairs: setup.human.pairs.map((asked) => {
			const pair = pairs.get(asked.n) as PairRecord;
			const translated = translationsOf(setup, pair);
			const replyOf = (side: Side) => ({
				text: pair[side].text,
				...(translated[side] ? { translation: translated[side] } : {}),
			});
			return {
				id: asked.id,
				facts: setup.facts[pair.case] ?? { messages: [] },
				replies: [replyOf(asked.first), replyOf(otherOf(asked.first))],
				...(asked.better
					? {
							better:
								asked.better === "tie"
									? "tie"
									: asked.better === asked.first
										? "1"
										: "2",
						}
					: {}),
				...(asked.why ? { why: asked.why } : {}),
			};
		}),
		left: setup.human.pairs.filter((pair) => !pair.better).length,
	};
}

/** One act of theirs, kept; or why it cannot be. */
export function blindActed(
	context: ExperimentContext,
	n: number,
	act: BlindAct,
): BlindJudging | { left: number } | { refused: string } {
	const { comparisons } = context.records;
	const record = comparisons.get(n);
	if (!record?.ended || record.setup.kind === "same")
		return { refused: `compare:${n} has no two versions judged yet` };
	const { human, ...setup } = record.setup;
	const keep = (now: HumanPicks | undefined) =>
		comparisons.pick(n, [], {
			setup: { ...setup, ...(now ? { human: now } : {}) },
		});
	if (human?.finishedAt) return { refused: "they have finished: it stands" };
	if (act.act === "start") {
		// taken up again: the same pairs, their picks kept
		if (!human) {
			const now = drawn(comparisons.pairsOf(n), act.opened);
			if (now.pairs.length === 0)
				return { refused: "no pair is left that they have not seen" };
			keep(now);
		}
		return blindJudging(context, n) as BlindJudging;
	}
	if (!human) return { refused: "they are not judging it" };
	if (act.act === "giveUp") {
		keep(undefined);
		return { left: 0 };
	}
	const left = human.pairs.filter((pair) => !pair.better).length;
	if (act.act === "finish") {
		if (left) return { refused: `${left} are left to pick` };
		keep({ ...human, finishedAt: context.clock().toISOString() });
		return { left };
	}
	const asked = human.pairs.find((pair) => pair.id === act.id);
	if (!asked || !["1", "2", "tie"].includes(act.better))
		return { refused: "a pick is 1, 2 or tie, on a pair they were shown" };
	const better =
		act.better === "tie"
			? "tie"
			: act.better === "1"
				? asked.first
				: otherOf(asked.first);
	const pairs = human.pairs.map((pair) =>
		pair === asked
			? { ...pair, better, why: act.why?.trim() || undefined }
			: pair,
	);
	keep({ ...human, pairs } as HumanPicks);
	return { left: pairs.filter((pair) => !pair.better).length };
}

/** How far they are, and what they found once they finished. */
export function humanJudgingOf(
	{ setup: { human } }: ComparisonRecord,
	pairs: readonly PairRecord[],
): HumanJudging | undefined {
	if (!human) return undefined;
	const picked = human.pairs.filter((pair) => pair.better);
	const judged = { count: picked.length, of: human.pairs.length };
	if (!human.finishedAt) return { judged };
	const count = (better: Side | "tie") =>
		picked.filter((pair) => pair.better === better).length;
	const judges = new Map(pairs.map((pair) => [pair.n, pair.better]));
	const compared = picked.filter((pair) => judges.get(pair.n));
	return {
		judged,
		found: {
			a: count("a"),
			b: count("b"),
			ties: count("tie"),
			asJudges: {
				count: compared.filter((pair) => judges.get(pair.n) === pair.better)
					.length,
				of: compared.length,
			},
			at: human.finishedAt,
		},
	};
}

// ── what no page is told while they judge ────────────────────────────────

/** `GET /api/experiments/:id/comparisons` without what a comparison they judge found, and what rests on it. */
export function comparisonsShown(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): ExperimentComparisons {
	const all = comparisonsIn(context, experiment);
	const now = context.records.comparisons.judgedNow();
	const isHidden = (n: number | undefined) =>
		n !== undefined && now.includes(n);
	if (!all.comparisons.some(({ n }) => isHidden(n))) return all;
	const restsHidden = (basis: DecisionBasis | undefined) =>
		basis?.on === "comparison" && isHidden(basis.n);
	const { fromStart, ...rest } = all;
	return {
		...rest,
		...(isHidden(fromStart) ? {} : { fromStart }),
		versions: all.versions.map(({ judged, comparison, ...version }) => ({
			...version,
			...(judged && !restsHidden(judged) ? { judged } : {}),
			...(comparison && !isHidden(comparison) ? { comparison } : {}),
		})),
		comparisons: all.comparisons.map(({ earlier, ...each }) => ({
			...(isHidden(each.n) ? withoutNumbers(each) : each),
			...(earlier ? { earlier: earlier.filter(({ n }) => !isHidden(n)) } : {}),
		})),
		decisions: all.decisions
			.filter((each) => !restsHidden(each.basis) && !isHidden(each.comparison))
			.map(({ confirmed, ...each }) => ({
				...each,
				...(confirmed && (confirmed === "waiting" || !isHidden(confirmed.n))
					? { confirmed }
					: {}),
			})),
	};
}

const withoutNumbers = <Said extends Pick<Comparison, "numbers">>({
	numbers: _,
	...said
}: Said) => said;

/** `GET /api/comparisons/:n`: while they judge it, neither its pairs nor what it found. */
export function detailShown(
	context: ExperimentContext,
	n: number,
): ComparisonDetail | undefined {
	const detail = comparisonDetail(context, n);
	const now = context.records.comparisons.judgedNow();
	if (!detail) return undefined;
	const { earlier, ...said } = detail;
	return {
		...(now.includes(n)
			? { ...withoutNumbers(said), pairs: [], facts: {} }
			: said),
		...(earlier
			? { earlier: earlier.filter((each) => !now.includes(each.n)) }
			: {}),
	};
}
