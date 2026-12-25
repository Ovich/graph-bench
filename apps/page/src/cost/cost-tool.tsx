// The Cost view over a range: what made its runs cost what they did, in dollars. The total and its largest step said
// first; the four token kinds with their share of the dollars beside their share of the tokens, for the two differ; then
// every call, run by run in the order sent, or by step, costliest first; all bars on one scale. A call opens beside them.
import {
	type CallRow,
	missingCostWordsOf,
	type NodeCost,
	noCallWordsOf,
	type RangeCostTotals,
	type RangeNodeCost,
	type RangeRun,
	stepPathOf,
} from "@graph-bench/contracts";
import { useMemo } from "react";
import {
	type CallPlace,
	CallTitle,
	OpenedCallView,
	useListedCall,
} from "../calls";
import { countOf, dollarsOf, percentOf, tokensOf } from "../lib/amount-words";
import { useWidth } from "../lib/clock";
import { ColumnDollars, decimalsOf } from "../lib/column-dollars";
import { useKept } from "../lib/kept";
import { NameCell } from "../lib/name-cell";
import { Fact, matchesFilter, ToolRow } from "../lib/tool-page";
import {
	KeptFact,
	type ListedRun,
	ListOrder,
	NextFact,
	NodeList,
	type RangeReading,
	RunRows,
	type RunsPlace,
	RunsTool,
	useNodeList,
} from "../runs";
import { CostStrip } from "./cost-strip";
import { KINDS, KindBar } from "./kind-bar";
import { runCostWordsOf } from "./run-cost-words";
import "./cost-tool.css";

/** With this few calls the rows are the picture: no strip. */
const FEW_CALLS = 12;

type Order = "time" | "node";
const ORDERS: { order: Order; words: string; title: string }[] = [
	{
		order: "time",
		words: "in time",
		title: "every call, run by run, in the order sent",
	},
	{
		order: "node",
		words: "by node",
		title: "the steps of every run together, costliest first",
	},
];

interface CostRow {
	/** Its address, `intake/r812/0003`. */
	key: string;
	row: CallRow;
	/** The graph its step is of: the called run's, for a call of one. */
	graphId: string;
	/** What its run cost, with the runs it called. */
	ofRun: number | null;
}
type Listed = ListedRun<CostRow> | { run?: undefined; rows: CostRow[] };

const keyOf = ({ key }: CostRow) => key;
const stepOf = ({ row, graphId }: CostRow) => ({ graphId, path: row.path });
const worthOf = ({ row }: CostRow) => row.cost ?? 0;

/** A run's list as made from its rows, kept while they are the same. */
const listedFrom = new WeakMap<CallRow[], ListedRun<CostRow>>();
const NO_ROW: CallRow[] = [];

function listedOf(
	run: RangeRun,
	rows: CallRow[],
	nothing: string | undefined,
): ListedRun<CostRow> {
	const held = listedFrom.get(rows);
	if (held?.run === run) return held;
	const listed = {
		run,
		rows: rows.map((row) => ({
			key: `${run.address}/${row.number ?? `row-${row.seq}`}`,
			row,
			graphId:
				row.nestedRun?.slice(0, row.nestedRun.lastIndexOf("/")) ?? run.graphId,
			ofRun: run.cost,
		})),
		spanMs: 1,
		...(rows.length === 0 && {
			says: { words: nothing ?? noCallWordsOf(run) },
		}),
	};
	if (rows !== NO_ROW) listedFrom.set(rows, listed);
	return listed;
}

export function CostTool(props: {
	place: RunsPlace;
	range: RangeReading<"cost">;
	liveSeq: number;
	onOpen: (call: CallPlace | undefined) => void;
}) {
	const { place } = props;
	const { answer } = props.range;
	const [order, setOrder] = useKept<Order>("cost:order", () => "time");
	const isByNode = order === "node";
	const totals = answer?.totals;
	const runs = useMemo(
		() =>
			answer?.runs.map((run) =>
				listedOf(
					run,
					answer.rows[run.address] ?? NO_ROW,
					answer.nothing[run.address],
				),
			),
		[answer],
	);
	const listed = useListedCall(place, runs, props.liveSeq, props.onOpen);
	const { rows, key: openedKey } = listed;
	const opened = openedKey
		? (listed.row ?? {
				key: openedKey,
				graphId: "",
				ofRun: null,
				row: listed.unlisted(),
			})
		: undefined;
	const nodes = useNodeList<RangeNodeCost, CostRow>({
		nodes: totals?.perNode ?? NO_NODE,
		rows,
		keyOf,
		stepOf,
		worthOf,
		opened: listed.row,
	});
	const all: Listed[] | undefined =
		runs && (isByNode ? [{ rows: nodes.ordered }] : runs);
	const only = runs?.length === 1 && !place.earlier ? runs[0] : undefined;
	const scale = useMemo(
		() =>
			Math.max(
				...rows.map(worthOf),
				...(isByNode
					? (totals?.perNode ?? []).map(({ cost }) => cost ?? 0)
					: []),
			) || 1,
		[rows, isByNode, totals],
	);
	const decimals = decimalsOf(rows.map(({ row }) => row.cost));
	const hasModels = useMemo(
		() => new Set(rows.map(({ row }) => row.model)).size > 1,
		[rows],
	);
	const line = (
		each: CostRow,
		openKey: string | undefined,
		isChild = false,
	) => (
		<CallLine
			key={each.key}
			each={each}
			isChild={isChild}
			withModel={hasModels}
			scale={scale}
			decimals={decimals}
			all={isChild ? totals?.cost : each.ofRun}
			open={each.key === openKey}
			onToggle={() => listed.open(each.key === openKey ? undefined : each.key)}
		/>
	);
	return (
		<RunsTool<CostRow, Listed>
			name="cost"
			noun="call"
			place={place}
			runs={all}
			problem={props.range.problem}
			totals={totals}
			readsAll={isByNode}
			facts={
				totals && (
					<CostFacts
						totals={totals}
						fromState={only?.run.callsFrom === "state"}
						unpriced={rows
							.filter(({ row }) => row.cost == null && row.number !== null)
							.map(keyOf)}
						place={place}
						opened={openedKey}
						onOpen={listed.goTo}
					/>
				)
			}
			extra={<ListOrder orders={ORDERS} order={order} onOrder={setOrder} />}
			isNarrowed={false}
			onWiden={() => undefined}
			isShown={({ row, graphId }, filter) =>
				matchesFilter(
					filter,
					row.number ?? "",
					[graphId, ...row.path].join(" › "),
					row.nestedRun ?? "",
					row.model ?? "",
				)
			}
			keyOf={keyOf}
			isOpenable={(each, isNarrowed) =>
				each.row.number !== null &&
				(!isByNode || nodes.isListed(each, isNarrowed))
			}
			opened={opened}
			onOpen={(each) => listed.open(each?.key)}
			pane={{
				label: "the call opened",
				title: ({ row }) => <CallTitle row={row} />,
				body: ({ row }) => (
					<>
						{listed.row && <CostOfCall call={row} />}
						<OpenedCallView opened={listed.detail} withoutCache />
					</>
				),
			}}
		>
			{(shown, openKey, none) => (
				<>
					{totals && <Kinds cost={totals} />}
					{isByNode ? (
						<NodeList
							list={nodes}
							shown={shown.flatMap(({ rows }) => rows)}
							isNarrowed={shown !== all}
							place={place}
							name="cost"
							className="cost-list"
							opened={openKey}
							none={none}
							head={<CostHead scale={scale} />}
							cells={(node) => (
								<>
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
									<span className="r cost-share">
										{node.cost === null ? "" : percentOf(node.share)}
									</span>
								</>
							)}
							call={(each) => line(each, openKey, true)}
							restWords={(rest) =>
								`, ${dollarsOf(rest.reduce((sum, each) => sum + worthOf(each), 0))} together`
							}
						/>
					) : (
						<CostInTime
							place={place}
							shown={shown as ListedRun<CostRow>[]}
							none={none}
							scale={scale}
							opened={openKey}
							standsAtRow={listed.standsAtRow}
							onOpen={listed.open}
							line={(each) => line(each, openKey)}
						/>
					)}
				</>
			)}
		</RunsTool>
	);
}

const NO_NODE: RangeNodeCost[] = [];

function CostInTime(props: {
	place: RunsPlace;
	shown: ListedRun<CostRow>[];
	none: React.ReactNode;
	scale: number;
	opened?: string;
	standsAtRow?: string;
	onOpen: (key: string) => void;
	line: (each: CostRow) => React.ReactNode;
}) {
	const scroller = useWidth<HTMLDivElement>();
	const only = props.shown.length === 1 ? props.shown[0] : undefined;
	return (
		<>
			{only && only.rows.length > FEW_CALLS && (
				<CostStrip
					calls={only.rows.map(({ row }) => row)}
					picked={only.rows.find(({ key }) => key === props.opened)?.row.number}
					onPick={(number) => props.onOpen(`${only.run.address}/${number}`)}
				/>
			)}
			<RunRows<CostRow>
				runs={props.shown}
				place={props.place}
				scroller={scroller}
				keyOf={keyOf}
				opened={props.opened}
				standsAtRow={props.standsAtRow}
				className="cost-list"
				component="cost-calls"
				none={props.none}
				head={() => (
					<>
						<span>call</span>
						<span>step</span>
						<CostHead scale={props.scale} ofRun />
					</>
				)}
				row={props.line}
			/>
		</>
	);
}

const CostHead = (props: { scale: number; ofRun?: boolean }) => (
	<>
		<span>dollars, 0 to {dollarsOf(props.scale)}</span>
		<span className="r">cost</span>
		<span
			className="r cost-share"
			title={`its share of what ${props.ofRun ? "its run" : "the range"} cost`}
		>
			share
		</span>
	</>
);

function CallLine(props: {
	each: CostRow;
	/** Under its step: its run is said, not its step again. */
	isChild: boolean;
	withModel: boolean;
	scale: number;
	decimals: number;
	/** What its share is of: its run's cost, or by step the range's. */
	all?: number | null;
	open: boolean;
	onToggle: () => void;
}) {
	const { row, key } = props.each;
	return (
		<ToolRow
			className={[
				"dt-row cost-call",
				props.isChild && "child",
				props.open && "open",
			]
				.filter(Boolean)
				.join(" ")}
			address={row.address && `gbench://${row.address}`}
			value={row}
			expanded={props.open}
			testId="cost-call"
			attributes={{
				"data-call": row.number ?? undefined,
				"data-open-key": key,
			}}
			onOpen={props.onToggle}
		>
			<span className="calls-n">{props.isChild ? "" : row.number}</span>
			<NameCell path={props.isChild ? [key] : stepPathOf(row)}>
				{props.withModel && (
					<span className="remark">{row.model?.replace(/^claude-/, "")}</span>
				)}
			</NameCell>
			<KindBar
				cost={row.cost ?? null}
				dollars={row.dollars}
				scale={props.scale}
			/>
			<span className="r">
				<ColumnDollars
					dollars={row.cost}
					decimals={props.decimals}
					missing={missingCostWordsOf(row.costWhy)}
				/>
			</span>
			<span className="r f cost-share">
				{row.cost && props.all ? percentOf(row.cost / props.all) : ""}
			</span>
		</ToolRow>
	);
}

/** The total, then what made it: the largest step, the largest kind. */
function CostFacts(props: {
	totals: RangeCostTotals;
	/** One run, its usage read from its thread's state. */
	fromState: boolean;
	unpriced: string[];
	place: RunsPlace;
	opened?: string;
	onOpen: (key: string) => void;
}) {
	const { totals } = props;
	const [largest] = totals.perNode;
	const isOfGraphs =
		new Set(totals.perNode.map(({ graphId }) => graphId)).size > 1;
	const { dollars } = totals;
	const kind =
		dollars &&
		KINDS.reduce((held, each) =>
			dollars[each.kind] > dollars[held.kind] ? each : held,
		);
	const failed = totals.perNode
		.filter((node) => node.cost === null && !node.why)
		.reduce((sum, node) => sum + node.calls, 0);
	return (
		<>
			<KeptFact
				totals={totals}
				unseen={totals.withoutCalls}
				value={runCostWordsOf(totals.cost, totals.calls, failed)}
				label={`for ${countOf(totals.calls, "call")}`}
				testId="cost-total"
			/>
			{largest?.cost != null && totals.perNode.length > 1 && (
				<Fact
					value={percentOf(largest.share)}
					label={`${[...(isOfGraphs ? [largest.graphId] : []), ...largest.path].join(" › ")}, the largest step`}
				/>
			)}
			{kind && totals.cost ? (
				<Fact
					value={percentOf(dollars[kind.kind] / totals.cost)}
					label={`${kind.words}, the largest kind`}
				/>
			) : null}
			{totals.cost !== null && (
				<NextFact
					place={props.place}
					keys={props.unpriced}
					all={totals.notPriced}
					words={`${countOf(totals.notPriced, "call")} with no price, not in the total`}
					opened={props.opened}
					onOpen={props.onOpen}
					testId="cost-not-priced"
				/>
			)}
			{props.fromState && <Fact value="" label="usage read from its state" />}
		</>
	);
}

/** The four kinds: dollars, and beside them the tokens, whose shares are another matter. */
function Kinds(props: { cost: RangeCostTotals }) {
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
