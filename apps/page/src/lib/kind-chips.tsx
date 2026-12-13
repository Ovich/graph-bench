// The kind chips of a list's bar (prototype `kind-chips`): one toggle per kind with its count.
// Pressed chips narrow the list to those kinds; none pressed, every kind shows.
import "./kind-chips.css";

export interface KindCount {
	kind: string;
	count: number;
}

export function KindChips(props: {
	kinds: KindCount[];
	pressed: ReadonlySet<string>;
	onToggle: (kind: string) => void;
}) {
	return (
		<fieldset
			className="dt-chips kind-chips"
			aria-label="filter by kind"
			data-component="kind-chips"
		>
			{props.kinds.map(({ kind, count }) => (
				<button
					type="button"
					key={kind}
					className="dt-chip"
					aria-pressed={props.pressed.has(kind)}
					data-testid={`kind-chip-${kind}`}
					onClick={() => props.onToggle(kind)}
				>
					{kind} <b>{count}</b>
				</button>
			))}
		</fieldset>
	);
}
