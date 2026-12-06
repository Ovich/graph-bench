// The kind chips of a list's bar (prototype `kind-chips`): one toggle per kind with its count, and a mismatch chip when
// the list has any. Pressed chips narrow the list to those kinds; none pressed, every kind shows.
import "./kind-chips.css";

export interface KindCount {
	kind: string;
	count: number;
}

export function KindChips(props: {
	kinds: KindCount[];
	pressed: ReadonlySet<string>;
	onToggle: (kind: string) => void;
	/** A chip beside the kinds that keeps only the rows marked as mismatches. */
	mismatch?: { count: number; pressed: boolean; onToggle: () => void };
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
			{props.mismatch && (
				<button
					type="button"
					className="dt-chip mismatch"
					aria-pressed={props.mismatch.pressed}
					data-testid="kind-chip-mismatch"
					onClick={props.mismatch.onToggle}
				>
					⚠ mismatch <b>{props.mismatch.count}</b>
				</button>
			)}
		</fieldset>
	);
}
