// The Cost tool: what made the run cost what it did, in dollars. The total and its largest node said first; the four
// token kinds with their share of the dollars beside their share of the tokens, for the two differ; each call in order;
// then the nodes, costliest first, each opening into its calls on the same scale. A call opens beside them.
import {
	type CallRow,
	type CallsFrom,
	isModelCall,
	missingCostWordsOf,
	type NodeCost,
	noCallWordsOf,
	type RunCost,
} from "@graph-bench/contracts";
import { useEffect, useMemo, useState } from "react";
import { CallTitle, type OpenedCall, OpenedCallView } from "../calls";
import { countOf, dollarsOf, percentOf, tokensOf } from "../lib/amount-words";
import { useWidth } from "../lib/clock";
import { ColumnDollars, decimalsOf } from "../lib/column-dollars";
import { DevRow, DevTool, matchesFilter } from "../lib/dev-tool";
import { NameCell, useNameColumn } from "../lib/name-cell";
import { Fact, InspectorHead, Split, useOpenedRow } from "../lib/pane";
import { useReadJson } from "../lib/use-read-json";
import "./cost-tool.css";
import { CostStrip } from "./cost-strip";
import { KINDS, KindBar } from "./kind-bar";
import { runCostWordsOf } from "./run-cost-words";

/** With this few calls every node comes open, and the rows are the picture: no strip. */
const FEW_CALLS = 12;
/** How many of a node's calls show first, the costliest. */
const CALLS_FIRST = 8;

const costPathOf = (graphId: string, runName: string) =>
	`/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}/cost`;
const keyOf = (path: string[]) => path.join("/");

export function CostTool(props: {
	graphId: string;
	runName: string;
	liveSeq: number;
	/** Where the run's calls come from: what a run with no model call says (V4-3). */
	callsFrom: CallsFrom;
	rows: CallRow[];
	opened?: OpenedCall;
	openedNumber?: string;
	onOpen: (callNumber: string | undefined) => void;
}) {
	const reading = useReadJson<RunCost>(
		costPathOf(props.graphId, props.runName),
		props.liveSeq,
	);
	if (!reading)
		return (
			<div className="empty" data-testid="cost-reading">
				reading the run's cost…
			</div>
		);
	if ("problem" in reading)
		return (
			<div className="empty" data-testid="cost-read-failed">
				the run's cost could not be read ({reading.problem})
			</div>
		);
	return <CostOfRun {...props} cost={reading.value} />;
}

function CostOfRun(props: Parameters<typeof CostTool>[0] & { cost: RunCost }) {
	const { cost, openedNumber } = props;
	const calls = useMemo(() => props.rows.filter(isModelCall), [props.rows]);
	const [open, setOpen] = useState<Record<string, boolean>>({});
	const [whole, setWhole] = useState<Record<string, boolean>>({});
	const opened = calls.find((call) => call.number === openedNumber);
	const openedNode = opened && keyOf(opened.path);
	// a call opened from the strip opens its node, so its row is there to see
	useEffect(() => {
		if (openedNode) setOpen((was) => ({ ...was, [openedNode]: true }));
	}, [openedNode]);
	const isOpen = (key: string, index: number) =>
		open[key] ?? (calls.length <= FEW_CALLS || index === 0);
	return (
		<DevTool
			name="cost"
			className="cost-tool fill"
			testId="cost-tool"
			followsKeys={opened !== undefined}
			context={`${props.graphId}/${props.runName}`}
			facts={
				<CostFacts
					cost={cost}
					unpriced={calls.filter((call) => call.cost == null)}
					opened={openedNumber}
					onOpen={props.onOpen}
				/>
			}
			placeholder="Filter"
		>
			{(filter) => {
				const groups = cost.perNode.flatMap((node, index) => {
					const key = keyOf(node.path);
					const own = calls
						.filter((call) => keyOf(call.path) === key)
						.sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0));
					const byName = matchesFilter(filter, node.path.join(" › "));
					const held = byName
						? own
						: own.filter((call) =>
								matchesFilter(filter, call.number ?? "", call.model ?? ""),
							);
					if (held.length === 0 && !byName) return [];
					const shownOpen =
						isOpen(key, index) || (filter.trim() !== "" && !byName);
					const first = whole[key] ? held : held.slice(0, CALLS_FIRST);
					const extra =
						opened && held.includes(opened) && !first.includes(opened)
							? [opened]
							: [];
					return [
						{ node, key, held, open: shownOpen, shown: [...first, ...extra] },
					];
				});
				const order = groups.flatMap((group) =>
					group.open ? group.shown : [],
				);
				const at = opened ? order.indexOf(opened) : -1;
				const openAt = (index: number) => {
					const next = at < 0 ? undefined : order[index]?.number;
					return next ? () => props.onOpen(next) : undefined;
				};
				return (
					<Split
						label="the call opened"
						onClose={() => props.onOpen(undefined)}
						inspectorKey={openedNumber}
						inspector={
							opened && (
								<>
									<InspectorHead
										title={<CallTitle row={opened} />}
										onPrevious={openAt(at - 1)}
										onNext={openAt(at + 1)}
										onClose={() => props.onOpen(undefined)}
									/>
									<CostOfCall call={opened} />
									<OpenedCallView opened={props.opened} withoutCache />
								</>
							)
						}
					>
						{cost.calls === 0 ? (
							<div className="empty" data-testid="cost-no-call">
								{noCallWordsOf(props.callsFrom)}
							</div>
						) : (
							<CostList
								cost={cost}
								calls={calls}
								groups={groups}
								filter={filter}
								address={`${props.graphId}/${props.runName}`}
								openedNumber={openedNumber}
								onOpen={props.onOpen}
								onNode={(key, is) => setOpen((was) => ({ ...was, [key]: !is }))}
								onWhole={(key) => setWhole((was) => ({ ...was, [key]: true }))}
							/>
						)}
					</Split>
				);
			}}
		</DevTool>
	);
}

/** The total, then what made it: the largest node, the largest kind. */
function CostFacts(props: {
	cost: RunCost;
	unpriced: CallRow[];
	opened?: string;
	onOpen: (number: string) => void;
}) {
	const { cost } = props;
	const largest = cost.perNode[0];
	const kind =
		cost.dollars &&
		KINDS.reduce((held, each) =>
			(cost.dollars?.[each.kind] ?? 0) > (cost.dollars?.[held.kind] ?? 0)
				? each
				: held,
		);
	const failed = cost.perNode
		.filter((node) => node.cost === null && !node.why)
		.reduce((sum, node) => sum + node.calls, 0);
	return (
		<>
			<Fact
				lead
				value={runCostWordsOf(cost.cost, cost.calls, failed)}
				label={`for ${countOf(cost.calls, "call")}`}
				testId="cost-total"
			/>
			{largest?.cost != null && cost.perNode.length > 1 && (
				<Fact
					value={percentOf(largest.share)}
					label={`${largest.path.join(" › ")}, the largest node`}
				/>
			)}
			{kind && cost.dollars && cost.cost ? (
				<Fact
					value={percentOf(cost.dollars[kind.kind] / cost.cost)}
					label={`${kind.words}, the largest kind`}
				/>
			) : null}
			{cost.notPriced > 0 && cost.cost !== null && (
				<span className="fact" data-testid="cost-not-priced">
					<button
						type="button"
						title="open it; pressed again, the next"
						onClick={() => {
							const numbers = props.unpriced.flatMap(
								(call) => call.number ?? [],
							);
							const next =
								numbers[
									(numbers.indexOf(props.opened ?? "") + 1) % numbers.length
								];
							if (next) props.onOpen(next);
						}}
					>
						{countOf(cost.notPriced, "call")} with no price
					</button>
					, not in the total
				</span>
			)}
			{cost.fromState && <Fact value="" label="usage read from its state" />}
		</>
	);
}

/** The four kinds: dollars, and beside them the tokens, whose shares are another matter. */
function Kinds(props: { cost: RunCost }) {
	const { cost } = props;
	if (!cost.dollars || !cost.cost) return null;
	const tokens = {
		read: sumOf(cost.perNode, "read"),
		written: sumOf(cost.perNode, "written"),
		plain: sumOf(cost.perNode, "plain"),
		output: cost.output,
	};
	const all = tokens.read + tokens.written + tokens.plain + tokens.output || 1;
	return (
		<dl className="kinds" data-component="cost-kinds">
			{KINDS.map(({ kind, fill, words }) => (
				<div key={kind}>
					<dt>
						<i
							className={kind === "plain" ? "edge" : undefined}
							style={{ background: fill }}
						/>
						{words}
					</dt>
					<dd>
						<b>{dollarsOf(cost.dollars?.[kind])}</b>{" "}
						{percentOf((cost.dollars?.[kind] ?? 0) / (cost.cost as number))}
					</dd>
					<dd className="f" title={`${tokensOf(tokens[kind])} tokens`}>
						{percentOf(tokens[kind] / all)} of the tokens
					</dd>
				</div>
			))}
		</dl>
	);
}

const sumOf = (nodes: NodeCost[], kind: "read" | "written" | "plain") =>
	nodes.reduce((sum, node) => sum + node[kind], 0);

interface NodeGroup {
	node: NodeCost;
	key: string;
	/** Its calls, costliest first. */
	held: CallRow[];
	open: boolean;
	shown: CallRow[];
}

function CostList(props: {
	cost: RunCost;
	calls: CallRow[];
	groups: NodeGroup[];
	filter: string;
	address: string;
	openedNumber?: string;
	onOpen: (number: string | undefined) => void;
	onNode: (key: string, isOpen: boolean) => void;
	onWhole: (key: string) => void;
}) {
	const { cost, groups } = props;
	const { ref: scroller, width } = useWidth<HTMLDivElement>();
	useOpenedRow(scroller, props.openedNumber);
	const names = useMemo(() => cost.perNode.map((node) => node.path), [cost]);
	const column = useNameColumn(names, ["72 calls"], width);
	const scale = Math.max(...cost.perNode.map((node) => node.cost ?? 0)) || 1;
	const decimals = decimalsOf(cost.perNode.map((node) => node.cost));
	const several = new Set(props.calls.map((call) => call.model)).size > 1;
	return (
		<div
			className="dt-pane list cost-list"
			ref={scroller}
			style={column.style}
			data-testid="cost-nodes"
		>
			<Kinds cost={cost} />
			{props.calls.length > FEW_CALLS && (
				<CostStrip
					calls={props.calls}
					picked={props.openedNumber}
					onPick={props.onOpen}
				/>
			)}
			<div className="dt-head">
				<span />
				<span>node</span>
				<span>dollars, 0 to {dollarsOf(scale)}</span>
				<span className="r">cost</span>
				<span className="r">share</span>
			</div>
			<div className="dt-list">
				{groups.map(({ node, key, held, open, shown }) => {
					const rest = held.filter((call) => !shown.includes(call));
					return (
						<div key={key}>
							<DevRow
								className="dt-row cost-node"
								address={`${props.address}/node:${node.path.join(" › ")}`}
								value={node}
								testId="cost-node"
								attributes={{
									"data-node": key,
									"data-node-open": String(open),
								}}
								onOpen={() => props.onNode(key, open)}
							>
								<span className="dt-caret">{open ? "▾" : "▸"}</span>
								<NameCell
									path={node.path}
									parents={column.parents}
									title={node.path.join(" › ")}
								>
									<span className="remark">{countOf(node.calls, "call")}</span>
								</NameCell>
								<KindBar
									cost={node.cost}
									dollars={node.dollars}
									scale={scale}
								/>
								<span className="r" data-testid="cost-node-cost">
									<ColumnDollars
										dollars={node.cost}
										decimals={decimals}
										missing={missingCostWordsOf(node.why)}
									/>
								</span>
								<span className="r">
									{node.cost === null ? "" : percentOf(node.share)}
								</span>
							</DevRow>
							{open &&
								shown.map((call) => (
									<DevRow
										key={call.seq}
										className={
											call.number === props.openedNumber
												? "dt-row cost-call open"
												: "dt-row cost-call"
										}
										address={call.address}
										value={call}
										expanded={call.number === props.openedNumber}
										testId="cost-call"
										attributes={{
											"data-call": call.number ?? undefined,
											"data-open-key": call.number ?? undefined,
										}}
										onOpen={() =>
											props.onOpen(
												call.number === props.openedNumber
													? undefined
													: (call.number ?? undefined),
											)
										}
									>
										<span />
										<span className="cost-of-call">
											<span className="calls-n">{call.number}</span>
											{several && (
												<span className="remark">
													{call.model?.replace(/^claude-/, "")}
												</span>
											)}
										</span>
										<KindBar
											cost={call.cost ?? null}
											dollars={call.dollars}
											scale={scale}
										/>
										<span className="r">
											<ColumnDollars
												dollars={call.cost}
												decimals={decimals}
												missing={missingCostWordsOf(call.costWhy)}
											/>
										</span>
										<span className="r f">
											{call.cost && cost.cost
												? percentOf(call.cost / cost.cost)
												: ""}
										</span>
									</DevRow>
								))}
							{open && rest.length > 0 && (
								<button
									type="button"
									className="cost-rest"
									onClick={() => props.onWhole(key)}
								>
									{countOf(rest.length, "more call", "more calls")},{" "}
									{dollarsOf(
										rest.reduce((sum, call) => sum + (call.cost ?? 0), 0),
									)}{" "}
									together
								</button>
							)}
						</div>
					);
				})}
			</div>
			{groups.length === 0 && (
				<div className="dt-none">
					No node or call matches <b>{props.filter}</b>.
				</div>
			)}
		</div>
	);
}

/** The opened call's cost in its parts: tokens, what a million of them costs, dollars. */
function CostOfCall(props: { call: CallRow }) {
	const { call } = props;
	const { dollars, cost } = call;
	if (cost == null)
		return (
			<section className="costof">
				<p>{missingCostWordsOf(call.costWhy)}: not in the run's total</p>
			</section>
		);
	if (!dollars || !cost) return null;
	const plain = Math.max(
		0,
		(call.inputTokens ?? 0) - (call.read ?? 0) - (call.written ?? 0),
	);
	const tokens = {
		read: call.read ?? 0,
		written: call.written ?? 0,
		plain,
		output: call.outputTokens ?? 0,
	};
	return (
		<section className="costof" data-component="call-cost">
			<KindBar cost={cost} dollars={dollars} scale={cost} />
			<table>
				<thead>
					<tr>
						<th />
						<th className="r">tokens</th>
						<th className="r">per million</th>
						<th className="r">dollars</th>
						<th className="r">share</th>
					</tr>
				</thead>
				<tbody>
					{KINDS.map(({ kind, fill, words }) => (
						<tr key={kind}>
							<td>
								<i
									className={kind === "plain" ? "edge" : undefined}
									style={{ background: fill }}
								/>
								{words}
							</td>
							<td className="r">{tokensOf(tokens[kind])}</td>
							<td className="r">
								{tokens[kind]
									? `$${((dollars[kind] / tokens[kind]) * 1e6).toFixed(2)}`
									: ""}
							</td>
							<td className="r">
								<ColumnDollars
									dollars={dollars[kind]}
									decimals={decimalsOf([cost])}
								/>
							</td>
							<td className="r">{percentOf(dollars[kind] / cost)}</td>
						</tr>
					))}
				</tbody>
			</table>
		</section>
	);
}
