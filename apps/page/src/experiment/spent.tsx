import { dollarsOf } from "../lib/amount-words";
import { useExperimentsInstance } from "./instance-context";

/** What the replays cost, the project's budget in the tooltip. */
export function Spent(props: { dollars: number }) {
	const spending = useExperimentsInstance()?.spending;
	return (
		<span
			data-component="Spent"
			title={
				spending &&
				`the project: ${dollarsOf(spending.spent.total)} of ${dollarsOf(spending.cap.dollars)}`
			}
		>
			{dollarsOf(props.dollars)} spent
		</span>
	);
}
