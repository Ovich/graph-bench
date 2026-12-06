// One dense row of a dev-tool that opens its value in the json-viewer (one-design#D1, prototype `devRow`): a caret, the
// cells in the tool's grid, and under it the value; every row addressable (`c` copies its address, `y` its value).
import type { CSSProperties, ReactNode } from "react";
import { useState } from "react";
import { JsonViewer } from "../json-viewer";
import { DevRow } from "./dev-row";

/** The grid of a tool's rows and their head: the cells' widths, after the caret's. */
export const columnsOf = (columns: string): CSSProperties =>
	({ "--dt-cols": columns }) as CSSProperties;

/** Which rows are open: by id, kept while the tool is shown. */
export function useOpenRows() {
	const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
	return {
		isOpen: (id: string) => open.has(id),
		toggle: (id: string) =>
			setOpen((now) => {
				const next = new Set(now);
				if (next.has(id)) next.delete(id);
				else next.add(id);
				return next;
			}),
	};
}

export function DevLine(props: {
	id: string;
	columns: string;
	address: string;
	value: unknown;
	open: boolean;
	onToggle: () => void;
	component?: string;
	testId?: string;
	attributes?: Record<`data-${string}`, string>;
	title?: string;
	children: ReactNode;
}) {
	return (
		<>
			<DevRow
				className={props.open ? "dt-row open" : "dt-row"}
				id={props.id}
				address={props.address}
				value={props.value}
				expanded={props.open}
				style={columnsOf(props.columns)}
				component={props.component}
				testId={props.testId}
				attributes={props.attributes}
				title={props.title}
				onOpen={props.onToggle}
			>
				<span className="dt-caret">{props.open ? "▾" : "▸"}</span>
				{props.children}
			</DevRow>
			{props.open && (
				<div className="dt-body">
					<JsonViewer value={props.value} path={props.address} openDepth={2} />
				</div>
			)}
		</>
	);
}

/** The head of a tool's rows: its column names, `r:` ones right-aligned. */
export function DevHead(props: { columns: string; names: string[] }) {
	return (
		<div className="dt-head" style={columnsOf(props.columns)}>
			<span />
			{props.names.map((name, at) => (
				<span
					key={`${name}:${props.names.slice(0, at).filter((each) => each === name).length}`}
					className={name.startsWith("r:") ? "r" : ""}
				>
					{name.replace(/^r:/, "")}
				</span>
			))}
		</div>
	);
}
