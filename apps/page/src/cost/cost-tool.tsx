// The Cost tool (cost-cache#D20, one-design#D1, prototype `oneCost`): the dev-tool frame (title line with the CLI, one bar,
// the filter), the run's totals, then per node costliest first and per call in run order, each row opening its data in the
// json-viewer. Every number from the read API.
import {
	type CallRow,
	type CallsFrom,
	isModelCall,
	missingCostWordsOf,
	type NodeCost,
	noCallWordsOf,
	type RunCost,
} from "@graph-bench/contracts";
import { dollarsOf, percentOf, tokensOf } from "../lib/amount-words";
import { DenseDollars } from "../lib/dense-dollars";
import {
	DevHead,
	DevLine,
	DevTool,
	matchesFilter,
	useOpenRows,
} from "../lib/dev-tool";
import { useReadJson } from "../lib/use-read-json";
import "./cost-tool.css";
import { runCostWordsOf } from "./run-cost-words";

const NODE_COLUMNS =
	"minmax(180px,1.4fr) 56px 84px 64px minmax(120px,1fr) 70px 70px 70px 64px";
const CALL_COLUMNS =
	"44px minmax(180px,1.4fr) 150px 70px 70px 70px 70px 64px 84px";

const costPathOf = (graphId: string, runName: string) =>
	`/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}/cost`;

export function CostTool(props: {
	graphId: string;
	runName: string;
	liveSeq: number;
	/** Where the run's calls come from: what a run with no model call says (V4-3). */
	callsFrom: CallsFrom;
}) {
	const reading = useReadJson<RunCost>(
		costPathOf(props.graphId, props.runName),
		props.liveSeq,
	);
	const calls = useReadJson<CallRow[]>(
		`${costPathOf(props.graphId, props.runName).replace(/\/cost$/, "")}/calls`,
		props.liveSeq,
	);
	const open = useOpenRows();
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
	const cost = reading.value;
	const address = `${props.graphId}/${props.runName}`;
	const modelCalls = (calls && "value" in calls ? calls.value : []).filter(
		isModelCall,
	);
	return (
		<DevTool
			name="cost"
			className="cost-tool"
			testId="cost-tool"
			header={{
				title: "Cost",
				sub: "per node and per call · tokens and dollars",
				cli: `gbench show ${address} --cost`,
			}}
			context={`${address} · ${cost.calls} calls · ${cost.perNode.length} nodes · ${dollarsOf(cost.cost)}`}
			placeholder="filter nodes and calls"
		>
			{(filter) => (
				<div className="dt-pane">
					<div
						className="dt-stats"
						data-testid="cost-stats"
						data-component="cost-stats"
					>
						<Stat
							value={runCostWordsOf(cost.cost, cost.calls, failedCallsOf(cost))}
							name="cost"
							testId="cost-total"
						/>
						<Stat value={tokensOf(cost.calls)} name="calls" />
						<Stat value={tokensOf(cost.input)} name="tokens in" />
						<Stat value={tokensOf(cost.output)} name="tokens out" />
						<Stat
							value={percentOf(cost.readShare)}
							name="of input read from the cache"
						/>
					</div>
					{cost.fromState && (
						<p className="f dt-note" data-testid="cost-from-state">
							from state: the usage its thread's state kept
						</p>
					)}
					{cost.calls === 0 ? (
						<p className="f dt-note" data-testid="cost-no-call">
							{noCallWordsOf(props.callsFrom)}
						</p>
					) : (
						<>
							<div className="dt-section">
								per node <span className="f">costliest first</span>
							</div>
							<DevHead
								columns={NODE_COLUMNS}
								names={[
									"node",
									"r:calls",
									"r:cost",
									"r:share",
									"",
									"r:read",
									"r:written",
									"r:plain",
									"r:out",
								]}
							/>
							<div className="dt-list" data-testid="cost-nodes">
								{cost.perNode
									.filter((node) =>
										matchesFilter(filter, node.path.join(" › ")),
									)
									.map((node) => {
										const name = node.path.join(" › ");
										return (
											<NodeCostRow
												key={name}
												node={node}
												address={`${address}/node:${name}`}
												open={open.isOpen(`node:${name}`)}
												onToggle={() => open.toggle(`node:${name}`)}
											/>
										);
									})}
							</div>
							{cost.notPriced > 0 && (
								<p className="f dt-note" data-testid="cost-not-priced">
									{cost.notPriced} calls not priced
								</p>
							)}
							<div className="dt-section">
								per call <span className="f">in run order</span>
							</div>
							<DevHead
								columns={CALL_COLUMNS}
								names={[
									"#",
									"node",
									"model",
									"r:in",
									"r:read",
									"r:written",
									"r:plain",
									"r:out",
									"r:cost",
								]}
							/>
							<div className="dt-list" data-testid="cost-calls">
								{modelCalls
									.filter((call) =>
										matchesFilter(
											filter,
											call.node,
											call.model ?? "",
											call.number ?? "",
										),
									)
									.map((call) => (
										<CallCostRow
											key={call.seq}
											call={call}
											address={call.address ?? `${address}/${call.number}`}
											open={open.isOpen(`call:${call.seq}`)}
											onToggle={() => open.toggle(`call:${call.seq}`)}
										/>
									))}
							</div>
						</>
					)}
					<div className="dt-foot">
						{cost.calls} calls · {dollarsOf(cost.cost)} · {tokensOf(cost.input)}{" "}
						in · {tokensOf(cost.output)} out · prices: the model's table, $/M
						tokens
					</div>
				</div>
			)}
		</DevTool>
	);
}

function Stat(props: { value: string; name: string; testId?: string }) {
	return (
		<span>
			<b data-testid={props.testId}>{props.value}</b> {props.name}
		</span>
	);
}

function NodeCostRow(props: {
	node: NodeCost;
	address: string;
	open: boolean;
	onToggle: () => void;
}) {
	const { node } = props;
	return (
		<DevLine
			id={`cost-n-${node.path.join("-")}`}
			columns={NODE_COLUMNS}
			address={props.address}
			value={node}
			open={props.open}
			onToggle={props.onToggle}
		>
			<code className="dt-key" data-testid="cost-node">
				{node.path.join(" › ")}
			</code>
			<code className="r">{node.calls}</code>
			<code
				className="r"
				title={node.cost === null ? missingCostWordsOf(node.why) : undefined}
				data-testid="cost-node-cost"
			>
				<DenseDollars dollars={node.cost} />
			</code>
			<code className="r">{percentOf(node.share)}</code>
			<i className="dt-meter">
				<b style={{ width: `${node.share * 100}%` }} />
			</i>
			<code className="r">{tokensOf(node.read)}</code>
			<code className="r">{tokensOf(node.written)}</code>
			<code className="r">{tokensOf(node.plain)}</code>
			<code className="r">{tokensOf(node.output)}</code>
		</DevLine>
	);
}

/** A model call's own line: its tokens as the run's cost and cache readers split them, and its price. */
function CallCostRow(props: {
	call: CallRow;
	address: string;
	open: boolean;
	onToggle: () => void;
}) {
	const { call } = props;
	const plain =
		call.inputTokens === undefined
			? undefined
			: Math.max(0, call.inputTokens - (call.read ?? 0) - (call.written ?? 0));
	return (
		<DevLine
			id={`cost-c-${call.seq}`}
			columns={CALL_COLUMNS}
			address={props.address}
			value={call}
			open={props.open}
			onToggle={props.onToggle}
		>
			<code className="f">{call.number}</code>
			<code className="dt-key">{call.node}</code>
			<code className="f">{call.model ?? "—"}</code>
			<code className="r">{tokensOf(call.inputTokens)}</code>
			<code className="r">{tokensOf(call.read)}</code>
			<code className="r">{tokensOf(call.written)}</code>
			<code className="r">{tokensOf(plain)}</code>
			<code className="r">{tokensOf(call.outputTokens)}</code>
			<code
				className="r"
				title={
					call.cost === null ? missingCostWordsOf(call.costWhy) : undefined
				}
			>
				<DenseDollars dollars={call.cost} />
			</code>
		</DevLine>
	);
}

/** The run's failed calls: a node's missing cost with no why is its failed calls' (D15, §6). */
const failedCallsOf = (cost: RunCost) =>
	cost.perNode
		.filter((node) => node.cost === null && !node.why)
		.reduce((sum, node) => sum + node.calls, 0);
