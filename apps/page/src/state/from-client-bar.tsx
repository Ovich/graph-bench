// The bar State shows when it was opened from a Client `change` row (one-design#D13, prototype `FromClient`): where it came
// from, the state write it points at, and the way back.
import type { FromClient } from "../attention";

export function FromClientBar(props: { from: FromClient; onBack: () => void }) {
	const { from } = props;
	return (
		<div className="st-from" data-component="from-client">
			<span className="f">from Client</span>
			<code>row {from.row}</code>
			<span>
				change → <code>{from.channel}</code> written at <b>@{from.step}</b>
			</span>
			<span className="st-from-gap" />
			<button type="button" onClick={props.onBack}>
				← back to Client
			</button>
		</div>
	);
}
