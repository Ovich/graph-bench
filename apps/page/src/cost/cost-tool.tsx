// The Cost tool (cost-cache#D20, prototype v17 `cost()`): the run's cost, then per node, costliest first; every number from the read API.
import {
	type NodeCost,
	noPriceWordsOf,
	type RunCost,
} from "@graph-bench/contracts";
import { dollarsOf, percentOf, tokensOf } from "../lib/amount-words";
import { useReadJson } from "../lib/use-read-json";
import "./cost-tool.css";
import { runCostWordsOf } from "./run-cost-words";

const costPathOf = (graphId: string, runName: string) =>
	`/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}/cost`;

export function CostTool(props: {
	graphId: string;
	runName: string;
	liveSeq: number;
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
						value={runCostWordsOf(cost.cost, cost.calls)}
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
		</div>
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
				title={node.cost === null ? noPriceWordsOf(node.why) : undefined}
				data-testid="cost-node-cost"
			>
				{dollarsOf(node.cost)}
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
