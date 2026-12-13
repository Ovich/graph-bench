// A list and, beside it, the one thing opened from it: the list keeps its place and its size of type, the inspector
// scrolls on its own. Beside the list when there is room, under it (as a browser's own tools dock) when there is not.
import { type ReactNode, useEffect, useRef } from "react";
import { isTextField } from "../../text-field";
import "./pane.css";

export function Split(props: {
	children: ReactNode;
	/** What is opened; none, the list has the whole width. */
	inspector?: ReactNode;
	/** Changes with what is opened: the inspector then starts at its top. */
	inspectorKey?: string;
	label: string;
	onClose: () => void;
}) {
	const side = useRef<HTMLElement>(null);
	const open = props.inspector !== undefined;
	const latest = useRef(props.onClose);
	latest.current = props.onClose;
	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented) return;
			if (isTextField(event.target)) return;
			latest.current();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [open]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another thing opened starts at its top.
	useEffect(() => {
		side.current?.scrollTo({ top: 0 });
	}, [props.inspectorKey]);
	return (
		<div className="splitbox">
			<div className={open ? "split open" : "split"}>
				<div className="split-list">{props.children}</div>
				{open && (
					<aside
						className="split-side"
						aria-label={props.label}
						data-component="inspector"
						data-testid="inspector"
						ref={side}
					>
						{props.inspector}
					</aside>
				)}
			</div>
		</div>
	);
}

/** The inspector's own line: what is opened, the one before and after it, close. */
export function InspectorHead(props: {
	title: ReactNode;
	onPrevious?: () => void;
	onNext?: () => void;
	onClose: () => void;
}) {
	return (
		<div className="insp-head" data-component="inspector-head">
			<div className="insp-title">{props.title}</div>
			<button
				type="button"
				aria-label="previous"
				title="previous (k)"
				disabled={!props.onPrevious}
				onClick={props.onPrevious}
			>
				↑
			</button>
			<button
				type="button"
				aria-label="next"
				title="next (j)"
				disabled={!props.onNext}
				onClick={props.onNext}
			>
				↓
			</button>
			<button
				type="button"
				aria-label="close"
				title="close (Esc)"
				data-testid="inspector-close"
				onClick={props.onClose}
			>
				×
			</button>
		</div>
	);
}

/** One fact of a page's opening line: its figure, then what it counts. */
export function Fact(props: {
	value: ReactNode;
	label?: ReactNode;
	lead?: boolean;
	tone?: "err" | "warn";
	title?: string;
	testId?: string;
}) {
	return (
		<span
			className={`fact${props.lead ? " lead" : ""}${props.tone ? ` ${props.tone}` : ""}`}
			title={props.title}
		>
			<b data-testid={props.testId}>{props.value}</b>
			{props.label !== undefined && <> {props.label}</>}
		</span>
	);
}

/** What each fill of the page's bars means, in the order the bars draw them. */
export function Key(props: {
	parts: [fill: string, words: string][];
	children?: ReactNode;
	/** The rows cannot be read without it: it stays when something docks under them. */
	keep?: boolean;
}) {
	return (
		<div className={props.keep ? "key keep" : "key"} data-component="key">
			{props.parts.map(([fill, words]) => (
				<span key={words}>
					<i
						className={fill === "var(--plain)" ? "edge" : undefined}
						style={{ background: fill }}
					/>
					{words}
				</span>
			))}
			{props.children}
		</div>
	);
}
