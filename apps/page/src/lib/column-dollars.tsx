// Dollars down a column: the decimals are the column's, set by its largest amount, so the points line up and a smaller
// amount never reads longer than a larger one. The exact amount is in the tooltip, and in what the row opens.
import { dollarsOf, MISSING } from "./amount-words";

const DECIMALS_MIN = 2;
const DECIMALS_MAX = 6;

/** Three digits of the column's largest amount, and at least four decimals under a dollar. */
export function decimalsOf(amounts: (number | null | undefined)[]): number {
	const largest = Math.max(0, ...amounts.map((amount) => amount ?? 0));
	if (largest === 0 || largest >= 10) return DECIMALS_MIN;
	if (largest >= 1) return 3;
	return Math.min(
		DECIMALS_MAX,
		Math.max(4, 2 - Math.floor(Math.log10(largest))),
	);
}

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
	const under = dollars > 0 && dollars < 0.5 / 10 ** decimals;
	return (
		<span title={dollarsOf(dollars)}>
			{under
				? `<$${(1 / 10 ** decimals).toFixed(decimals)}`
				: `$${dollars.toFixed(decimals)}`}
		</span>
	);
}
