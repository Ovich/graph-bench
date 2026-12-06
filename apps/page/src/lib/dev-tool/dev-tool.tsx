// The dev-tool frame of Client, State, Calls, Graph, Cost, Cache and Experiments (one-design#D1, prototype §10): an optional
// title line with the CLI equivalent, one bar (the lead, the address and counts, the one `/` filter, the keys), and the
// tool's rows under it; the keys move over its `[data-row]` rows, `c` copies a row's address, `y` its value.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { copyText } from "../json-viewer";
import { isTextField } from "../text-field";
import "./dev-tool.css";
import { rowStepOf } from "./row-step";

/** The rows the keys move over: every `[data-row]` shown. */
const rowsIn = (root: HTMLElement) =>
	[...root.querySelectorAll<HTMLElement>("[data-row]")].filter(
		(row) => row.offsetParent !== null,
	);

export function DevTool(props: {
	/** The tool's name in the product: `graph`, `cost`: `<name>-header` and `<name>-bar` are its components. */
	name: string;
	/** The title line; none for a tool whose bar is its head (State). */
	header?: { title: string; sub: string; cli: string };
	/** Before the address in the bar: State's mode switch. */
	lead?: ReactNode;
	/** The address and counts of what is shown. */
	context: string;
	placeholder: string;
	/** After the address: the node chips of Cache. */
	extra?: ReactNode;
	/** Escape closes this first (a drawer); true when it did. */
	onEscape?: () => boolean;
	className?: string;
	testId?: string;
	children: (filter: string) => ReactNode;
}) {
	const [filter, setFilter] = useState("");
	const root = useRef<HTMLDivElement>(null);
	const filterField = useRef<HTMLInputElement>(null);
	// `/` is the filter's while the tool is shown, wherever the focus is: before the page's address field
	useEffect(() => {
		const onSlash = (event: KeyboardEvent) => {
			if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey)
				return;
			if (
				isTextField(event.target) ||
				event.target instanceof HTMLSelectElement
			)
				return;
			event.preventDefault();
			filterField.current?.focus();
		};
		window.addEventListener("keydown", onSlash, true);
		return () => window.removeEventListener("keydown", onSlash, true);
	}, []);
	// The first row is in the Tab order, so the rows are reachable with no click first (roving: focus moves by the keys).
	useEffect(() => {
		const rows = root.current ? rowsIn(root.current) : [];
		for (const row of rows) row.tabIndex = row === rows[0] ? 0 : -1;
	});
	// With no focus anywhere (the page just opened), the move keys take the first row.
	useEffect(() => {
		const onMove = (event: KeyboardEvent) => {
			if (
				rowStepOf(event.key) === 0 ||
				event.ctrlKey ||
				event.metaKey ||
				event.altKey ||
				document.activeElement !== document.body
			)
				return;
			const first = root.current ? rowsIn(root.current)[0] : undefined;
			if (!first) return;
			event.preventDefault();
			first.focus();
			first.scrollIntoView({ block: "nearest" });
		};
		window.addEventListener("keydown", onMove);
		return () => window.removeEventListener("keydown", onMove);
	}, []);
	const onKeyDown = (event: React.KeyboardEvent) => {
		if (event.ctrlKey || event.metaKey || event.altKey || !root.current) return;
		const target = event.target as HTMLElement;
		const inField = target.matches("input, select, textarea");
		if (event.key === "Escape") {
			if (props.onEscape?.()) return;
			if (inField && target === filterField.current) {
				setFilter("");
				target.blur();
			} else {
				const row = target.closest<HTMLElement>("[data-row]");
				if (row?.getAttribute("aria-expanded") === "true") row.click();
			}
			return;
		}
		if (event.key === "/" && !inField) {
			event.preventDefault();
			filterField.current?.focus();
			return;
		}
		if (inField) {
			if (event.key === "ArrowDown" && target === filterField.current) {
				event.preventDefault();
				rowsIn(root.current)[0]?.focus();
			}
			return;
		}
		const rows = rowsIn(root.current);
		const at = rows.indexOf(document.activeElement as HTMLElement);
		const step = rowStepOf(event.key);
		if (step !== 0) {
			event.preventDefault();
			const next =
				rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + step))];
			next?.focus();
			next?.scrollIntoView({ block: "nearest" });
			return;
		}
		const row = rows[at];
		if (!row) return;
		// Enter is the row's own (DevRow)
		if (event.key === "c" && row.dataset.address) copyText(row.dataset.address);
		if (event.key === "y" && row.dataset.value !== undefined)
			copyText(row.dataset.value);
	};
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the tool's keys act on the focused row (US5)
		<div
			className={`dev-tool ${props.className ?? ""}`.trim()}
			data-testid={props.testId}
			ref={root}
			onKeyDown={onKeyDown}
		>
			{props.header && (
				<div className="dt-title" data-component={`${props.name}-header`}>
					<b>{props.header.title}</b>
					<span className="f">{props.header.sub}</span>
					<span className="dt-grow" />
					<code className="dt-cli">$ {props.header.cli}</code>
					<button
						type="button"
						className="dt-copy"
						title="copy the CLI equivalent"
						onClick={() => copyText(props.header?.cli ?? "")}
					>
						copy
					</button>
				</div>
			)}
			<div
				className="dt-bar"
				data-component={`${props.name}-bar`}
				data-testid={`${props.name}-bar`}
			>
				{props.lead}
				<code className="dt-ctx" title={props.context}>
					{props.context}
				</code>
				{props.extra}
				<input
					ref={filterField}
					className="dt-q"
					type="search"
					placeholder={`/ ${props.placeholder}`}
					aria-label={props.placeholder}
					value={filter}
					onChange={(event) => setFilter(event.currentTarget.value)}
				/>
				<span className="dt-keys">
					<kbd>↑</kbd>
					<kbd>↓</kbd> move <kbd>↵</kbd> open <kbd>esc</kbd> close <kbd>/</kbd>{" "}
					filter <kbd>c</kbd> path <kbd>y</kbd> value
				</span>
			</div>
			{props.children(filter)}
		</div>
	);
}

/** Whether a row shows under the filter: any of its texts holds it, case apart. */
export const matchesFilter = (filter: string, ...texts: string[]): boolean => {
	const wanted = filter.trim().toLowerCase();
	return !wanted || texts.some((text) => text.toLowerCase().includes(wanted));
};
