// A view's first fact: what it saw of the range. Of a run it did not see it says so, never 0.
import {
	nothingWordsOf,
	type RangeNothing,
	type RangeRun,
	type RangeTotals,
	type RangeView,
} from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { Fact } from "../lib/tool-page";

/** The view saw none of the range's runs: it has no figure of them. */
export const isNoneSeen = ({ unseen, runs }: RangeTotals): boolean =>
	unseen > 0 && unseen === runs;

/** Why a run has no row, or not what the view counts, on its line. */
export const saysOf = (
	view: RangeView,
	run: RangeRun,
	code: RangeNothing | undefined,
): { words: string } | undefined =>
	code && { words: nothingWordsOf(view, run, code) };

export function KeptFact(props: {
	totals: RangeTotals;
	value: string | number;
	label: string;
	/** In place of both, where none of the runs was seen. */
	noneLabel?: string;
	testId?: string;
}) {
	const { totals, value } = props;
	const { unseen } = totals;
	if (isNoneSeen(totals))
		return (
			<Fact
				lead
				value="—"
				label={props.noneLabel ?? "nothing kept of these runs"}
				testId={props.testId}
			/>
		);
	return (
		<>
			<Fact
				lead
				value={
					typeof value === "number" ? value.toLocaleString("en-US") : value
				}
				label={props.label}
				testId={props.testId}
			/>
			{unseen > 0 && (
				<Fact
					value={unseen.toLocaleString("en-US")}
					label={`${unseen === 1 ? "run" : "runs"} without`}
					title={`${countOf(unseen, "run")} this view kept nothing of: each says why on its line`}
					testId="runs-without"
				/>
			)}
		</>
	);
}
