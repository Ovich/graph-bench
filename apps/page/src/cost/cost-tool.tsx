// The Cost tool (cost-cache#D20, prototype v17 `cost()`): the run's cost, then per node, costliest first; every number from the read API.
import {
	type CallsFrom,
	missingCostWordsOf,
	type NodeCost,
	noCallWordsOf,
	type RunCost,
} from "@graph-bench/contracts";
import { percentOf, tokensOf } from "../lib/amount-words";
import { DenseDollars } from "../lib/dense-dollars";
import { useReadJson } from "../lib/use-read-json";
import "./cost-tool.css";
import { runCostWordsOf } from "./run-cost-words";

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
	return (
		<div className="tool-pad cost-tool" data-testid="cost-tool">
			<section className="tool-card">
				<div className="stats" data-testid="cost-stats">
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
					<p className="f" data-testid="cost-from-state">
						from state: the usage its thread's state kept
					</p>
				)}
			</section>
			{cost.calls === 0 ? (
				<NoModelCall callsFrom={props.callsFrom} />
			) : (
				<section className="tool-card">
					<h3>Per node, costliest first</h3>
					<table className="cost-nodes" data-testid="cost-nodes">
						<thead>
							<tr>
								<th>node</th>
								<th className="r">calls</th>
								<th className="r">cost</th>
								<th className="r">share</th>
								<th />
								<th className="r">read · written · plain</th>
								<th className="r">out</th>
							</tr>
						</thead>
						<tbody>
							{cost.perNode.map((node) => (
								<NodeCostRow key={node.path.join("/")} node={node} />
							))}
						</tbody>
					</table>
					{cost.notPriced > 0 && (
						<p className="f" data-testid="cost-not-priced">
							{cost.notPriced} calls not priced
						</p>
					)}
				</section>
			)}
		</div>
	);
}

/** A run with no model call says so, in Calls' words, in place of the empty table (V4-3, D7). */
function NoModelCall(props: { callsFrom: CallsFrom }) {
	return (
		<section className="tool-card">
			<p className="f" data-testid="cost-no-call">
				{noCallWordsOf(props.callsFrom)}
			</p>
		</section>
	);
}

function Stat(props: { value: string; name: string; testId?: string }) {
	return (
		<div>
			<b data-testid={props.testId}>{props.value}</b>
			<span>{props.name}</span>
		</div>
	);
}

function NodeCostRow(props: { node: NodeCost }) {
	const { node } = props;
	return (
		<tr data-testid="cost-node">
			<td>{node.path.join(" › ")}</td>
			<td className="r">{node.calls}</td>
			<td
				className="r"
				title={node.cost === null ? missingCostWordsOf(node.why) : undefined}
				data-testid="cost-node-cost"
			>
				<DenseDollars dollars={node.cost} />
			</td>
			<td className="r">{percentOf(node.share)}</td>
			<td className="share-cell">
				<div className="share">
					<i style={{ width: `${node.share * 100}%` }} />
				</div>
			</td>
			<td className="r">
				{tokensOf(node.read)} · {tokensOf(node.written)} ·{" "}
				{tokensOf(node.plain)}
			</td>
			<td className="r">{tokensOf(node.output)}</td>
		</tr>
	);
}

/** The run's failed calls: a node's missing cost with no why is its failed calls' (D15, §6). */
const failedCallsOf = (cost: RunCost) =>
	cost.perNode
		.filter((node) => node.cost === null && !node.why)
		.reduce((sum, node) => sum + node.calls, 0);
