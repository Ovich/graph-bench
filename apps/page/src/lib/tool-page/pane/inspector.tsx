// What a pane and a page's opening lines are made of: the pane's own line, a fact, the key of the bars.
import type { ReactNode } from "react";
import "./pane.css";
import type { PaneSteps } from "./pane-steps";

/** The inspector's own line: what is opened, the one before and after it, close. */
export function InspectorHead(props: {
	title: ReactNode;
	steps: PaneSteps;
	onClose: () => void;
}) {
	const { what, at, of, go } = props.steps;
	const step = (name: string, by: 1 | -1, sign: string, keys: string) =>
		// nothing to step through: no arrows
		what && of === 0 ? null : (
			<button
				type="button"
				aria-label={[name, what].filter(Boolean).join(" ")}
				title={`${[name, what].filter(Boolean).join(" ")} (${keys})`}
				disabled={at + by < 0 || at + by >= of}
				onClick={() => go(by)}
			>
				{sign}
			</button>
		);
	return (
		<div
			className="insp-head"
			data-component="inspector-head"
			data-inside={what}
		>
			<div className="insp-title">{props.title}</div>
			{step("previous", -1, "↑", what ? "↑" : "k")}
			{what && of > 0 && (
				<span data-testid="pane-at">
					{at + 1} of {of}
				</span>
			)}
			{step("next", 1, "↓", what ? "↓" : "j")}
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
