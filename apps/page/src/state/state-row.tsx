// One row the State tool's keys move over (graph-bench-large-state US5): focusable, Enter opens it, its address and
// value copied by `c` and `y` (state-tool.tsx), clicks on its own buttons left to them.
import type { ReactNode } from "react";

export function StateRow(props: {
	className: string;
	address?: string;
	value?: unknown;
	expanded?: boolean;
	title?: string;
	id?: string;
	onOpen: () => void;
	children: ReactNode;
}) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: a CSS-grid row of the tool's lists, not a table's
		<div
			className={props.className}
			id={props.id}
			role="row"
			tabIndex={-1}
			title={props.title}
			data-row
			data-address={props.address}
			data-value={
				props.value === undefined
					? undefined
					: JSON.stringify(props.value ?? null, null, 2)
			}
			aria-expanded={props.expanded}
			onClick={(event) => {
				if ((event.target as HTMLElement).closest("button, select")) return;
				props.onOpen();
			}}
			onKeyDown={(event) => {
				if (event.key !== "Enter" || event.target !== event.currentTarget)
					return;
				event.preventDefault();
				props.onOpen();
			}}
		>
			{props.children}
		</div>
	);
}
