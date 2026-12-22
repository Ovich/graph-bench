// Dollars down a column: the decimals are the column's, set by its largest amount, so the points line up and a smaller
// amount never reads longer than a larger one; under a hundredth of a cent the CLI's `< $0.0001` (V3-10). The exact
// amount is in the tooltip, and in what the row opens.
import { columnDecimalsOf, columnDollarsText } from "@graph-bench/contracts";
import { dollarsOf, MISSING } from "./amount-words";

/** Three digits of the column's largest amount, and at least four decimals under a dollar. */
export const decimalsOf = columnDecimalsOf;

export function ColumnDollars(props: {
	dollars: number | null | undefined;
	decimals: number;
	/** Why it has none. */
	missing?: string;
}) {
	const { dollars, decimals } = props;
	if (dollars === null || dollars === undefined)
		return <span title={props.missing}>{MISSING}</span>;
	if (dollars === 0) return <span>$0</span>;
	return (
		<span title={dollarsOf(dollars)}>
			{columnDollarsText(dollars, decimals)}
		</span>
	);
}
