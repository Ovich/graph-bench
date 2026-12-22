// The graph switcher (`g`) and the address field (`/`) of the prototype v17's p-find (see-graph#D27). Read-only: they only move the page.
import type { GraphMark, GraphState, MarkCause } from "@graph-bench/contracts";
import { useState } from "react";
import type { PageAddress } from "../attention";
import { useKeyboardTip } from "../lib/explained";
import { graphMarkWordsOf } from "./graph-mark-words";
import { addressFrom, type HeldPlaces } from "./page-address";

export function GraphSwitcher(props: {
	graphs: GraphState[];
	marks: Record<string, GraphMark>;
	/** Each mark's cause, where its row named one (V3-13). */
	markCauses: Record<string, MarkCause>;
	/** The graphs the CLI says no server serves now: their mark says so (V3-1). */
	notServed: Set<string>;
	onGo: (graphId: string) => void;
	onClose: () => void;
}) {
	const [filter, setFilter] = useState("");
	const [chosen, setChosen] = useState(0);
	const shown = props.graphs.filter((graph) =>
		graph.graph_id.includes(filter.trim()),
	);
	const go = (graphId?: string) => {
		if (graphId) props.onGo(graphId);
		props.onClose();
	};
	/** The switcher's keys and what each does (c1-F8). */
	const switcherKeys: Record<string, () => void> = {
		Escape: props.onClose,
		Enter: () => go(shown[chosen]?.graph_id),
		ArrowDown: () => setChosen((at) => Math.min(at + 1, shown.length - 1)),
		ArrowUp: () => setChosen((at) => Math.max(at - 1, 0)),
	};
	return (
		<div className="pal-back">
			<div
				className="pal"
				data-testid="graph-switcher"
				role="dialog"
				aria-label="graphs"
			>
				<input
					// biome-ignore lint/a11y/noAutofocus: the switcher opens on `g` to be typed into at once.
					autoFocus
					value={filter}
					placeholder="graphs: type to filter, Enter goes, Esc closes"
					data-testid="graph-switcher-filter"
					onChange={(event) => {
						setFilter(event.target.value);
						setChosen(0);
					}}
					onKeyDown={(event) => switcherKeys[event.key]?.()}
				/>
				{shown.map((graph, index) => (
					<button
						type="button"
						key={graph.graph_id}
						className={index === chosen ? "pal-row on" : "pal-row"}
						data-testid={`switcher-${graph.graph_id}`}
						onClick={() => go(graph.graph_id)}
					>
						<span className="mono">{graph.graph_id}</span>
						<span className="f">{graph.state ?? ""}</span>
						{props.marks[graph.graph_id] && (
							<span
								className={`gmark ${props.marks[graph.graph_id]}`}
								title={graphMarkWordsOf(
									props.marks[graph.graph_id] as GraphMark,
									graph,
									props.notServed,
									props.markCauses[graph.graph_id],
								)}
							/>
						)}
					</button>
				))}
				{shown.length === 0 && (
					<div className="pal-none">
						{props.graphs.length
							? "no graph matches"
							: "No graph is attached, so no run is recorded. Your agent attaches your graph; then runs are kept while Record is on."}
					</div>
				)}
			</div>
		</div>
	);
}

/** The place shown, whole, at the foot: click, `/` or Enter to go to another. */
export function AddressBar(props: {
	address: string;
	/** A link that names nothing: the page stayed where it was. */
	problem?: string;
	onOpen: () => void;
}) {
	const says = `gbench://${props.address}: the address your agent takes; click to go to another`;
	const { reached, tip } = useKeyboardTip(says);
	return (
		<>
			{props.problem && (
				<span className="addr-problem" data-testid="address-problem">
					{props.problem}
				</span>
			)}
			<button
				type="button"
				className="addr"
				title={says}
				{...reached}
				data-testid="address-bar"
				data-component="address-bar"
				onClick={props.onOpen}
			>
				<span className="f">gbench://</span>
				<b>{props.address}</b>
				{tip}
			</button>
		</>
	);
}

export function AddressField(props: {
	projectName: string;
	graphIds: string[];
	held: HeldPlaces;
	onGo: (address: PageAddress) => void;
	onClose: () => void;
}) {
	const [typed, setTyped] = useState("");
	const [problem, setProblem] = useState<string | null>(null);
	return (
		<div className="addr editing">
			<span className="f">gbench://</span>
			<input
				// biome-ignore lint/a11y/noAutofocus: the field opens on `/` to be typed into at once.
				autoFocus
				value={typed}
				placeholder={`${props.projectName}/<graph_id>/<run>/<call>`}
				aria-label="address"
				data-testid="address-input"
				onChange={(event) => {
					setTyped(event.target.value);
					setProblem(null);
				}}
				onBlur={props.onClose}
				onKeyDown={(event) => {
					if (event.key === "Escape") props.onClose();
					if (event.key !== "Enter") return;
					// the page stays where it is if the address is not there
					const reading = addressFrom(
						typed,
						props.projectName,
						props.graphIds,
						props.held,
					);
					if ("problem" in reading) return setProblem(reading.problem);
					props.onGo(reading.goTo);
					props.onClose();
				}}
			/>
			{problem && (
				<span className="addr-problem" data-testid="address-problem">
					{problem}
				</span>
			)}
		</div>
	);
}
