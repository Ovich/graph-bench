// The human's calibration (the compare spec, second slice; its name the human's, 2026-12-15): pairs drawn by lot, shown with nothing that names a side, each pick
// kept at once, taken up again later. What they find stands beside the judges' numbers and is never in them.
import { randomBytes, randomInt } from "node:crypto";
import type {
	ActivityRow,
	Calibration,
	CalibrationAct,
	CalibrationPairs,
	CalibrationRefusal,
	Side,
} from "@graph-bench/contracts";
import type { ExperimentContext } from "../experiment";
import {
	type CalibrationPicks,
	type ComparisonRecord,
	type ComparisonSetup,
	type PairRecord,
	sidePicked,
} from "../records";
import { addressOf, groupsOf, otherOf, shuffled } from "./compare-pairs";

/** As many as a human reads with care in one sitting; one a case. */
const PAIRS_ASKED = 12;

/** One pair a case, by lot; never one they have opened, or one that no judge had to read. */
function drawn(
	pairs: readonly PairRecord[],
	opened: readonly number[],
): CalibrationPicks {
	const read = pairs.filter((pair) => pair.file !== undefined);
	const open = shuffled(read.filter((pair) => !opened.includes(pair.n)));
	const usual = new Set(read.map((pair) => pair.case)).size;
	const isShort =
		new Set(open.map((pair) => pair.case)).size < Math.min(usual, PAIRS_ASKED);
	return {
		...(isShort ? { unseen: open.length } : {}),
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

const leftIn = ({ pairs }: CalibrationPicks): number =>
	pairs.filter((pair) => !pair.better).length;

/** What they judge now; undefined when they do not. */
export function calibrationPairsOf(
	context: ExperimentContext,
	n: number,
): CalibrationPairs | undefined {
	const { comparisons } = context.records;
	const setup = comparisons.get(n)?.setup;
	if (!setup?.calibration || setup.calibration.finishedAt) return undefined;
	const pairs = new Map(comparisons.pairsOf(n).map((pair) => [pair.n, pair]));
	return {
		pairs: setup.calibration.pairs.map(({ n, first, ...asked }) => {
			const pair = pairs.get(n) as PairRecord;
			const translated = translationsOf(setup, pair);
			const replyOf = (side: Side) => ({
				text: pair[side].text,
				...(translated[side] ? { translation: translated[side] } : {}),
			});
			return {
				...asked,
				facts: setup.facts[pair.case] ?? { messages: [] },
				replies: [replyOf(first), replyOf(otherOf(first))],
			};
		}),
		left: leftIn(setup.calibration),
		...(setup.calibration.unseen ? { unseen: setup.calibration.unseen } : {}),
	};
}

/** One act of theirs, kept; or why it cannot be. */
export function blindActed(
	context: ExperimentContext,
	n: number,
	act: CalibrationAct,
): CalibrationPairs | { left: number } | CalibrationRefusal {
	const { comparisons } = context.records;
	const record = comparisons.get(n);
	if (
		!record?.ended ||
		record.setup.kind === "selfCheck" ||
		record.setup.imported
	)
		return { refused: `compare:${n} has no two versions judged yet` };
	const { calibration, ...setup } = record.setup;
	if (calibration?.finishedAt)
		return { refused: "they have finished: it stands" };
	const kept = (now?: CalibrationPicks) => {
		const calibrationSeen = [
			...(setup.calibrationSeen ?? []),
			...(calibration?.pairs ?? []).map((pair) => pair.n),
		];
		comparisons.pick(n, [], {
			setup: {
				...setup,
				...(now ? { calibration: now } : { calibrationSeen }),
			},
		});
		return { left: now ? leftIn(now) : 0 };
	};
	if (act.act === "start") {
		// taken up again: the same pairs, their picks kept
		const seen = [...(act.opened ?? []), ...(setup.calibrationSeen ?? [])];
		const now = calibration ?? drawn(comparisons.pairsOf(n), seen);
		if (now.pairs.length === 0)
			return { refused: "no pair is left that they have not seen" };
		if (!calibration) kept(now);
		return calibrationPairsOf(context, n) as CalibrationPairs;
	}
	if (!calibration) return { refused: "they are not calibrating on it" };
	if (act.act === "giveUp") return kept();
	if (act.act === "finish")
		return leftIn(calibration)
			? { refused: `${leftIn(calibration)} are left to pick` }
			: kept({ ...calibration, finishedAt: context.clock().toISOString() });
	const { id, better, why, was } = act;
	const asked = calibration.pairs.find((pair) => pair.id === id);
	if (!["1", "2", "tie"].includes(better) || !asked)
		return { refused: "a pick is 1, 2 or tie, on a pair they were shown" };
	if (asked.better !== was)
		return {
			refused: "this pair was picked meanwhile, in another tab",
			now: calibrationPairsOf(context, n) as CalibrationPairs,
		};
	return kept({
		...calibration,
		pairs: calibration.pairs.map((pair) => {
			if (pair.id !== id) return pair;
			const { why: _before, ...rest } = pair;
			return { ...rest, better, ...(why?.trim() ? { why: why.trim() } : {}) };
		}),
	});
}

/** How far they are, and what they found once they finished. */
export function calibrationOf(
	{ setup: { calibration } }: ComparisonRecord,
	pairs: readonly PairRecord[],
): Calibration | undefined {
	if (!calibration) return undefined;
	const of = calibration.pairs.length;
	const judged = { count: of - leftIn(calibration), of };
	if (!calibration.finishedAt) return { judged };
	const judges = new Map(pairs.map((pair) => [pair.n, pair.better]));
	const sides = calibration.pairs.map(sidePicked);
	const count = (better: Side | "tie") =>
		sides.filter((side) => side === better).length;
	const compared = calibration.pairs.filter((pair) => judges.get(pair.n));
	const judgeAgreement = compared.filter(
		(pair) => judges.get(pair.n) === sidePicked(pair),
	);
	return {
		judged,
		found: {
			a: count("a"),
			b: count("b"),
			ties: count("tie"),
			judgeAgreement: { count: judgeAgreement.length, of: compared.length },
			asJudges: { count: judgeAgreement.length, of: compared.length },
			at: calibration.finishedAt,
		},
	};
}

// ── what no page is told while they judge ────────────────────────────────

type Told = Record<string, unknown>;

/**
 * An answer for the page without what a comparison under the human's calibration found: its numbers, its pairs, every decision on it
 * and every mention of its finding. The agent's answers are not cut: it has judged nothing and may not say.
 */
export function withoutJudged<Answer>(
	context: ExperimentContext,
	answer: Answer,
): Answer {
	const now = context.records.comparisons.calibratingNow();
	if (now.length === 0) return answer;
	const isNow = (n: unknown) => now.includes(n as number);
	/** `{n, found}` of a basis, a confirmation or an earlier one; `{side, n}`, which says it chose one. */
	const says = (value: unknown): boolean => {
		const { n, found, side, by } = (value ?? {}) as Told;
		return (
			(isNow(n) && (typeof found === "string" || side !== undefined)) ||
			(Array.isArray(by) && by.some(says))
		);
	};
	const isCut = (each: unknown) => {
		const { basis, start, comparison, kind } = (each ?? {}) as Told;
		return (
			says(each) ||
			(!!kind && [basis, start].some(says)) ||
			(!!basis && isNow(comparison))
		);
	};
	const cut = (value: unknown): unknown => {
		if (Array.isArray(value))
			return value.filter((each) => !isCut(each)).map(cut);
		if (value === null || typeof value !== "object") return value;
		const isJudged = "judges" in value && isNow((value as Told).n);
		return Object.fromEntries(
			Object.entries(value).flatMap(([key, each]) => {
				const isNamed =
					(key === "comparison" || key === "fromStart") && isNow(each);
				if (says(each) || isNamed || (isJudged && key === "numbers")) return [];
				if (isJudged && key === "pairs") return [[key, []]];
				if (isJudged && key === "facts") return [[key, {}]];
				return [[key, cut(each)]];
			}),
		);
	};
	return cut(answer) as Answer;
}

/** A row of Activity that names one of them keeps its place and says nothing. */
export const withoutWords = (
	context: ExperimentContext,
	row: ActivityRow,
): ActivityRow => {
	const named = context.records.comparisons
		.calibratingNow()
		.find((n) =>
			new RegExp(`\\bcompare:${n}\\b`).test(`${row.command} ${row.text}`),
		);
	return named
		? {
				...row,
				command: undefined,
				text: `compare:${named}, while you calibrate on it`,
			}
		: row;
};
