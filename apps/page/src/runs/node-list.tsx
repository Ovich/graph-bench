// The steps of a range, the first the one to look at, each opened into its calls: how Cost and Cache list by node.
import { type ReactNode, useMemo, useState } from "react";
import { countOf } from "../lib/amount-words";
import { NameCell } from "../lib/name-cell";
import { ToolRow, useToolList } from "../lib/tool-page";
import type { RunsPlace } from "./runs-place";
import "./node-list.css";

/** With this few calls every step comes open. */
const FEW_CALLS = 12;
/** How many of a step's calls show first. */
const CALLS_FIRST = 8;

/** A step of a graph and what the range's calls of it come to. */
interface StepNode {
	graphId: string;
	path: string[];
	calls: number;
}

export const nodeKeyOf = ({ graphId, path }: Omit<StepNode, "calls">) =>
	[graphId, ...path].join("/");

/** Which steps are open, and their calls in the order listed: by the steps' order, in each the most first. */
export function useNodeList<Node extends StepNode, Row>(props: {
	nodes: Node[];
	rows: Row[];
	keyOf: (row: Row) => string;
	/** The step a call is of. */
	stepOf: (row: Row) => Omit<StepNode, "calls">;
	/** What a step's calls are listed by, the most first. */
	worthOf: (row: Row) => number;
	opened?: Row;
}) {
	const { nodes, rows, stepOf, worthOf } = props;
	const [chosen, setChosen] = useState<Record<string, boolean>>({});
	const [whole, setWhole] = useState<Record<string, boolean>>({});
	const openedStep = props.opened && nodeKeyOf(stepOf(props.opened));
	const isOpen = (key: string) =>
		key === openedStep ||
		(chosen[key] ??
			(rows.length <= FEW_CALLS || key === (nodes[0] && nodeKeyOf(nodes[0]))));
	const ordered = useMemo(() => {
		const of = Map.groupBy(rows, (row) => nodeKeyOf(stepOf(row)));
		return nodes.flatMap((node) =>
			(of.get(nodeKeyOf(node)) ?? []).sort((a, b) => worthOf(b) - worthOf(a)),
		);
	}, [nodes, rows, stepOf, worthOf]);
	return {
		ordered,
		isListed: (row: Row, isNarrowed: boolean) =>
			isNarrowed || isOpen(nodeKeyOf(stepOf(row))),
		/** The steps the filters leave something of, each with its calls. */
		groupsOf: (shown: Row[], isNarrowed: boolean) => {
			const of = Map.groupBy(shown, (row) => nodeKeyOf(stepOf(row)));
			return nodes.flatMap((node) => {
				const key = nodeKeyOf(node);
				const held = of.get(key) ?? [];
				if (isNarrowed && held.length === 0) return [];
				const first = whole[key] ? held : held.slice(0, CALLS_FIRST);
				const opened = held.find(
					(row) =>
						props.opened && props.keyOf(row) === props.keyOf(props.opened),
				);
				return [
					{
						node,
						key,
						isOpen: isNarrowed || isOpen(key),
						calls:
							opened && !first.includes(opened) ? [...first, opened] : first,
						rest: held.filter((row) => !first.includes(row) && row !== opened),
					},
				];
			});
		},
		onNode: (key: string) =>
			setChosen((was) => ({ ...was, [key]: !isOpen(key) })),
		onWhole: (key: string) => setWhole((was) => ({ ...was, [key]: true })),
	};
}

export function NodeList<Node extends StepNode, Row>(props: {
	list: ReturnType<typeof useNodeList<Node, Row>>;
	shown: Row[];
	isNarrowed: boolean;
	place: RunsPlace;
	/** `cost`. */
	name: string;
	className: string;
	opened?: string;
	none: ReactNode;
	/** The columns after the step's name. */
	head: ReactNode;
	cells: (node: Node) => ReactNode;
	call: (row: Row) => ReactNode;
	/** What the calls not listed come to. */
	restWords: (rest: Row[]) => string;
}) {
	const { list, name, place } = props;
	const groups = list.groupsOf(props.shown, props.isNarrowed);
	const hasGraphs = new Set(groups.map(({ node }) => node.graphId)).size > 1;
	const { ref } = useToolList({
		rowCount: groups.length,
		opened: props.opened,
	});
	return (
		<div
			className={`dt-pane list node-list ${props.className}`}
			ref={ref}
			data-testid={`${name}-nodes`}
			data-component={`${name}-nodes`}
		>
			<div className="dt-head">
				<span />
				<span>step</span>
				{props.head}
			</div>
			{place.earlier && (
				<div className="run-earlier">
					reading the calls of {countOf(place.earlier.runs, "earlier run")}…
				</div>
			)}
			{props.none}
			<div className="dt-list">
				{groups.map(({ node, key, isOpen, calls, rest }) => (
					<div key={key}>
						<ToolRow
							className="dt-row node-row"
							value={node}
							testId={`${name}-node`}
							attributes={{
								"data-node": key,
								"data-node-open": String(isOpen),
							}}
							onOpen={() => list.onNode(key)}
						>
							<span className="dt-caret">{isOpen ? "▾" : "▸"}</span>
							<NameCell
								path={[...(hasGraphs ? [node.graphId] : []), ...node.path]}
							>
								<span className="remark">{countOf(node.calls, "call")}</span>
							</NameCell>
							{props.cells(node)}
						</ToolRow>
						{isOpen && calls.map(props.call)}
						{isOpen && rest.length > 0 && (
							<button
								type="button"
								className="node-rest"
								onClick={() => list.onWhole(key)}
							>
								{countOf(rest.length, "more call", "more calls")}
								{props.restWords(rest)}
							</button>
						)}
					</div>
				))}
			</div>
		</div>
	);
}
