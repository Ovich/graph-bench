// The bar and keys of a ToolPage (one-design#D1): the page's facts, the one `/` filter, and the keys over its
// `[data-row]` rows; `c` copies a row's address, `y` its value.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { copyText } from "../../json-viewer";
import { isTextField } from "../../text-field";
import "./dev-tool.css";
import { rowStepOf } from "./row-step";

/** The rows the keys move over: every `[data-row]` shown. */
const rowsIn = (root: HTMLElement) =>
	[...root.querySelectorAll<HTMLElement>("[data-row]")].filter(
		(row) => row.offsetParent !== null,
	);

/** The first of these rows the person sees: a long list may be scrolled, and only the part of it in view is drawn. */
function firstSeen(rows: HTMLElement[]): HTMLElement | undefined {
	const list = rows[0]?.closest<HTMLElement>(".list");
	if (!list) return rows[0];
	const head = list.querySelector<HTMLElement>(".dt-head")?.offsetHeight ?? 0;
	const box = list.getBoundingClientRect();
	return (
		rows.find((row) => row.getBoundingClientRect().top >= box.top + head) ??
		rows[0]
	);
}

/** The focus is nowhere, or on a control of the page's frame (a tab just chosen): the move keys are then the list's. */
function isFocusElsewhere(tool: HTMLElement | null): boolean {
	const on = document.activeElement;
	if (!on || on === document.body) return true;
	return (
		!tool?.contains(on) &&
		on.closest('[role="menu"], [role="dialog"], .labmenu') === null &&
		!isTextField(on) &&
		!(on instanceof HTMLSelectElement)
	);
}

export function DevTool(props: {
	/** The tool's name in the product: `graph`, `cost`: `<name>-bar` and `<name>-facts` are its components. */
	name: string;
	/** The page's opening line: its facts, each once. */
	facts: ReactNode;
	/** Something is opened beside the rows: the keys then open the row they move to. */
	followsKeys?: boolean;
	placeholder: string;
	/** What is typed, where the page keeps it itself: told by `onFilter`. */
	filter?: string;
	onFilter?: (filter: string) => void;
	onFilterEnter?: () => void;
	/** After the address: the node chips of Cache. */
	extra?: ReactNode;
	className?: string;
	testId?: string;
	/** `clear` empties the filter, for a page that says nothing matches. */
	children: (filter: string, clear: () => void) => ReactNode;
}) {
	const [typed, setTyped] = useState("");
	const filter = props.filter ?? typed;
	const setFilter = (next: string) => {
		setTyped(next);
		props.onFilter?.(next);
	};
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
		const first = firstSeen(rows);
		for (const row of rows) row.tabIndex = row === first ? 0 : -1;
	});
	// With no focus anywhere (the page just opened), the move keys take the first row and open it, as they go on from one
	// opened (D1-5).
	useEffect(() => {
		const onMove = (event: KeyboardEvent) => {
			if (
				rowStepOf(event.key) === 0 ||
				event.ctrlKey ||
				event.metaKey ||
				event.altKey ||
				event.defaultPrevented ||
				!isFocusElsewhere(root.current)
			)
				return;
			const rows = root.current ? rowsIn(root.current) : [];
			// something opened by the pointer: the keys go on from it
			const openable = rows.filter((row) => row.hasAttribute("aria-expanded"));
			const opened = openable.findIndex(
				(row) => row.getAttribute("aria-expanded") === "true",
			);
			const next =
				opened < 0
					? firstSeen(openable.length > 0 ? openable : rows)
					: openable[opened + rowStepOf(event.key)];
			if (!next) return;
			event.preventDefault();
			next.focus({ preventScroll: opened >= 0 });
			if (opened >= 0 && next.closest(".split.open")) next.click();
			else {
				next.scrollIntoView({ block: "nearest" });
				if (opened < 0 && next.getAttribute("aria-expanded") === "false")
					next.click();
			}
		};
		window.addEventListener("keydown", onMove);
		return () => window.removeEventListener("keydown", onMove);
	}, []);
	const onKeyDown = (event: React.KeyboardEvent) => {
		if (event.ctrlKey || event.metaKey || event.altKey || !root.current) return;
		const target = event.target as HTMLElement;
		const inField = target.matches("input, select, textarea");
		if (event.key === "Escape") {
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
			if (event.key === "Enter" && target === filterField.current)
				props.onFilterEnter?.();
			if (event.key === "ArrowDown" && target === filterField.current) {
				event.preventDefault();
				rowsIn(root.current)[0]?.focus();
			}
			return;
		}
		// with something opened, the keys go from what is opened to what can be: the same steps as the pane's arrows
		const rows = rowsIn(root.current).filter(
			(row) => !props.followsKeys || row.hasAttribute("aria-expanded"),
		);
		const focused = rows.indexOf(document.activeElement as HTMLElement);
		const at =
			focused < 0 && props.followsKeys
				? rows.findIndex((row) => row.getAttribute("aria-expanded") === "true")
				: focused;
		const step = rowStepOf(event.key);
		if (step !== 0) {
			event.preventDefault();
			const next =
				rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + step))];
			next?.focus({ preventScroll: props.followsKeys });
			if (!props.followsKeys) next?.scrollIntoView({ block: "nearest" });
			if (props.followsKeys && next?.getAttribute("aria-expanded") === "false")
				next.click();
			return;
		}
		const row = rows[at];
		if (!row) return;
		// Enter is the row's own (DevRow)
		if (event.key === "c" && row.dataset.address) copyText(row.dataset.address);
		if (event.key === "y" && row.dataset.value !== undefined)
			copyText(row.dataset.value);
	};
	const filterInput = (
		<input
			ref={filterField}
			className="dt-q"
			type="search"
			placeholder={props.placeholder}
			title="/ filter · j k move · Enter open · Esc close · c copy address · y copy value"
			aria-label={props.placeholder}
			value={filter}
			onChange={(event) => setFilter(event.currentTarget.value)}
		/>
	);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the tool's keys act on the focused row (US5)
		<div
			className={`dev-tool ${props.className ?? ""}`.trim()}
			data-testid={props.testId}
			ref={root}
			onKeyDown={onKeyDown}
		>
			<div
				className="dt-bar"
				data-component={`${props.name}-bar`}
				data-testid={`${props.name}-bar`}
			>
				<div className="facts" data-component={`${props.name}-facts`}>
					{props.facts}
				</div>
				{props.extra}
				{filterInput}
			</div>
			{props.children(filter, () => setFilter(""))}
		</div>
	);
}

/** A path as typed or as shown: `offer.screen`, `offer › screen` and `offer/screen` are one. */
const plainOf = (text: string) =>
	text.toLowerCase().replace(/\s*[›/.]\s*/g, " ");

/** Whether a row shows under the filter: any of its texts holds it, case apart. */
export const matchesFilter = (filter: string, ...texts: string[]): boolean => {
	const wanted = plainOf(filter).trim();
	return !wanted || texts.some((text) => plainOf(text).includes(wanted));
};
