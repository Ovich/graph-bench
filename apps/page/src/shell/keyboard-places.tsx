// The graph switcher (`g`) and the address field (`/`) of the prototype v17's p-find (see-graph#D27). Read-only: they only move the page.
import type { ActivityMark, GraphState } from "@graph-bench/contracts";
import { useState } from "react";
import type { PageAddress } from "../attention";
import { useKeyboardTip } from "../lib/explained";
import { graphMarkOf, graphMarkWordsOf } from "./graph-mark-words";
import { addressFrom } from "./page-address";
import { SERVING_WORD } from "./sources-line";

export function GraphSwitcher(props: {
	graphs: GraphState[];
	/** Those that ran in the time shown, the most used first. */
	ran: string[];
	/** What Activity marks on the graphs. */
	marks: Record<string, ActivityMark>;
	/** The graphs the CLI says no server serves now: their mark says so (V3-1). */
	notServed: Set<string>;
	onGo: (graphId: string) => void;
	onClose: () => void;
}) {
	const [filter, setFilter] = useState("");
	const [chosen, setChosen] = useState(0);
	const rankOf = ({ graph_id }: GraphState) => {
		const at = props.ran.indexOf(graph_id);
		return at < 0 ? props.ran.length : at;
	};
	const shown = props.graphs
		.filter((graph) => graph.graph_id.includes(filter.trim()))
		.toSorted((one, other) => rankOf(one) - rankOf(other));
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
				{shown.map((graph, index) => {
					const mark = graphMarkOf(graph, props.marks);
					return (
						<button
							type="button"
							key={graph.graph_id}
							className={index === chosen ? "pal-row on" : "pal-row"}
							data-testid={`switcher-${graph.graph_id}`}
							onClick={() => go(graph.graph_id)}
						>
							<span
								className={
									props.ran.includes(graph.graph_id) ? "mono" : "mono f"
								}
							>
								{graph.graph_id}
							</span>
							<span className="f">
								{graph.state && graph.state !== "up"
									? SERVING_WORD[graph.state]
									: ""}
							</span>
							{mark && (
								<span
									className={`gmark ${mark}`}
									title={graphMarkWordsOf(mark, graph, props.notServed)}
								/>
							)}
						</button>
					);
				})}
				{shown.length === 0 && (
					<div className="pal-none">
						{props.graphs.length
							? "no graph matches"
							: "No graph is attached yet. Ask your agent to attach yours."}
					</div>
				)}
			</div>
		</div>
	);
}

/** The place shown, whole, at the foot: click, `/` or Enter to go to another. */
export function AddressBar(props: {
	address: string;
	/** The address names what the CLI reads too: a run, a call, a lab. */
	isAgents: boolean;
	/** A link that names nothing: the page stayed where it was. */
	problem?: string;
	onOpen: () => void;
}) {
	const says = `gbench://${props.address}: ${props.isAgents ? "the address your agent takes; " : ""}click to go to another`;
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
					const reading = addressFrom(typed, props.projectName, props.graphIds);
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
