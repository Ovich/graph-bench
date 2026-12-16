// One row a dev-tool's keys move over (graph-bench-large-state US5, one-design#D1): focusable, Enter opens it when it
// opens anything, its address and value copied by `c` and `y` (dev-tool.tsx), clicks on its own buttons left to them.
import type { CSSProperties, ReactNode } from "react";

export function DevRow(props: {
	className: string;
	address?: string;
	value?: unknown;
	expanded?: boolean;
	title?: string;
	id?: string;
	style?: CSSProperties;
	/** The row's component name in the product (`client-row`, `call-row`). */
	component?: string;
	testId?: string;
	/** More attributes on the row (`data-testid`, a `data-*` the page's tests read). */
	attributes?: Record<string, string | undefined>;
	/** Absent for a row with nothing to open: a click or Enter does nothing. */
	onOpen?: () => void;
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
			style={props.style}
			data-component={props.component}
			data-testid={props.testId}
			{...props.attributes}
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
				props.onOpen?.();
			}}
			onKeyDown={(event) => {
				if (event.key !== "Enter" || event.target !== event.currentTarget)
					return;
				event.preventDefault();
				props.onOpen?.();
			}}
		>
			{props.children}
		</div>
	);
}
