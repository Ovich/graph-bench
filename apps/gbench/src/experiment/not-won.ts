// `gbench show <version> --not-won` (sequential-testing §3.1): the judged cases a version did not win on the main question
// (the first that is no guard), lowest first, each with its label, its difference and how many of its pairs it lost; the
// stop's `next:` line, so a stopped version is read where it lost.
import {
	type CriterionVerdict,
	EXIT,
	notWonLineOf,
	type PairRow,
	type VerbAnswer,
	wonEveryCaseWordsOf,
} from "@graph-bench/contracts";
import { experimentLabellingOf } from "../cases";
import { Compare, pairRowsOf } from "../compare";
import { answerOf } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { originalIn } from "./experiment-state";
import { comparisonOf } from "./verdict-words";

/** A case not won: on the main question, the version minus the original, and its judged pairs lost of them all. */
interface CaseNotWon {
	case: string;
	label?: string;
	delta: number;
	lost: number;
	of: number;
}

/** A pair's answer on the reading lost by the version: fewer of the picks, or a lower grade or pass. */
function isPairLost({ readings }: PairRow, reading: string): boolean {
	const on = readings.find((each) => each.reading === reading);
	if (!on || on.pending) return false;
	if (on.bShare !== undefined) return on.bShare < 0.5;
	return on.a !== undefined && on.b !== undefined && on.b < on.a;
}

/** The cases of the main question's verdict at or under 0, lowest first, those with an answer still to come left out. */
function casesNotWon(
	main: CriterionVerdict,
	rows: readonly PairRow[],
	labelOf: (name: string) => string | undefined,
): CaseNotWon[] {
	const byCase = Map.groupBy(rows, (row) => row.case);
	return main.deltas.flatMap(({ case: name, delta }) => {
		const pairs = byCase.get(name) ?? [];
		const isJudged = pairs.every(
			({ readings }) =>
				!readings.some((each) => each.reading === main.reading && each.pending),
		);
		if (delta > 0 || !isJudged) return [];
		const label = labelOf(name);
		return [
			{
				case: name,
				...(label ? { label } : {}),
				delta,
				lost: pairs.filter((pair) => isPairLost(pair, main.reading)).length,
				of: pairs.length,
			},
		];
	});
}

/** None where the version has no verdict on a main question yet: its plain show says so. */
export function notWonAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
	/** `gbench show <address>`, in the experiment's own numbering as `show` reads it. */
	showLine: (address: string) => string,
): VerbAnswer | undefined {
	const { records } = context;
	const comparison = comparisonOf(
		records,
		experiment,
		originalIn(records, experiment),
		version,
	);
	const mainName = comparison?.setup.criteria.find(
		({ guardrail }) => !guardrail,
	)?.name;
	const main =
		comparison &&
		Compare.stateOf(records, comparison.n)?.verdicts.find(
			({ reading }) => reading === mainName,
		);
	if (!comparison || !main) return undefined;
	const notWon = casesNotWon(
		main,
		pairRowsOf(records, comparison),
		experimentLabellingOf(records, experiment).labelOf,
	);
	const [first] = notWon;
	return answerOf(
		context,
		"show",
		first ? notWon.map(notWonLineOf).join("\n") : wonEveryCaseWordsOf(version),
		[showLine(first ? `${version}/${first.case}` : version)],
		EXIT.done,
		{ notWon },
	);
}
