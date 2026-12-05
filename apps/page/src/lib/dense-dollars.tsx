// An amount in a dense place (a table row, the strip): "< $0.0001" below it, the exact amount in its tooltip (experience-fixes#D16).
import { denseDollarsOf } from "./amount-words";

export function DenseDollars(props: { dollars: number | null | undefined }) {
	const { shown, exact } = denseDollarsOf(props.dollars);
	return <span title={exact}>{shown}</span>;
}
