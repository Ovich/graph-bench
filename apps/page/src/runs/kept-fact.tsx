// A view's first fact: what it saw of the range. Of a run it did not see it says so, never 0.
import type { RangeTotals } from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { Fact } from "../lib/tool-page";

export function KeptFact(props: {
	totals: RangeTotals;
	/** Runs the view kept nothing of and cannot say had nothing. */
	unseen: number;
	value: string | number;
	label: string;
	testId?: string;
}) {
	const { totals, unseen } = props;
	const isNoneSeen = unseen > 0 && unseen === totals.runs;
	return (
		<>
			<Fact
				lead
				value={isNoneSeen ? "—" : props.value}
				label={isNoneSeen ? "nothing kept of these runs" : props.label}
				testId={props.testId}
			/>
			{unseen > 0 && !isNoneSeen && (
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
