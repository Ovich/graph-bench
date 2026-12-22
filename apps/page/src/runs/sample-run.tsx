// A replayed sample's run (prototype `RunPage`, `RunNodes`): the nodes it ran in order on a timeline, each with its time
// and calls, the case's node marked; then every model call with its model · effort · cost · cache. Read-only.
import type { SampleRun } from "@graph-bench/contracts";
import { denseDollarsOf } from "../lib/amount-words";
import { callNameOf } from "../lib/call-name";
import { isNotThere, ReadProblem } from "../lib/read-problem";
import { useRetriedRead } from "../lib/use-read-json";
import "./sample-run.css";
import { Loading } from "../lib/loading";

export const sampleRunPathOf = (id: string) =>
	`/api/samples?id=${encodeURIComponent(id)}`;

const seconds = (ms: number) =>
	ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
/** Dollars by the page's rule for a dense place; a model with no price says so. */
const dollars = (value: number | null) =>
	value === null ? "no price" : denseDollarsOf(value).shown;
const when = (iso: string) =>
	iso
		? new Date(iso).toLocaleString("en-GB", {
				dateStyle: "medium",
				timeStyle: "short",
			})
		: "";

/** A node's bar on the run's timeline, as shares of the run's time; none when the sample kept no times. */
function barOf(
	node: { at?: number; ms?: number },
	total: number,
): { left: string; width: string } | undefined {
	if (node.at === undefined || node.ms === undefined || total <= 0)
		return undefined;
	const left = Math.min(100, (node.at / total) * 100);
	return {
		left: `${left.toFixed(1)}%`,
		width: `${Math.max(0.6, Math.min(100 - left, (node.ms / total) * 100)).toFixed(1)}%`,
	};
}

export function SampleRunView(props: { run: SampleRun }) {
	const { sample, node: caseNode, graph } = props.run;
	const total = Math.max(
		sample.ms,
		...sample.nodes.map((each) => (each.at ?? 0) + (each.ms ?? 0)),
	);
	const callsOf = (node: string) =>
		sample.calls.filter((call) => call.node === node).length;
	return (
		<div className="pg" data-component="RunPage">
			<div className="pg-h">
				<b>{sample.id}</b>
				<span className="soft">
					{[
						graph,
						`${sample.nodes.length} ${sample.nodes.length === 1 ? "node" : "nodes"}`,
						`${sample.calls.length} ${sample.calls.length === 1 ? "call" : "calls"}`,
						seconds(sample.ms),
						dollars(sample.cost),
						when(sample.at),
					]
						.filter(Boolean)
						.join(" · ")}
				</span>
			</div>
			<div className="pg-sub faint">
				case <code>{sample.case}</code> on <b>{sample.version}</b>{" "}
				<code>{sample.commit.slice(0, 7)}</code>
				{sample.through ? (
					<>
						{" "}
						· through <code>{sample.through}</code>
					</>
				) : null}
			</div>
			{sample.nodes.length ? (
				<div className="rgrid" data-component="RunNodes">
					<div className="rn rh">
						<span>step</span>
						<span>node</span>
						<span>timeline</span>
						<span className="num">time</span>
						<span>calls</span>
						<span />
					</div>
					{sample.nodes.map((each, at) => {
						const bar = barOf(each, total);
						const calls = callsOf(each.node);
						return (
							// biome-ignore lint/suspicious/noArrayIndexKey: a run's nodes never move
							<div className="rn" key={at} data-node={each.node}>
								<span className="faint">{at + 1}</span>
								<code>{each.node}</code>
								<span className="rbar">{bar && <i style={bar} />}</span>
								<span className="num">
									{each.ms === undefined ? "–" : seconds(each.ms)}
								</span>
								<span className="soft">
									{calls ? `${calls} ${calls === 1 ? "call" : "calls"}` : ""}
								</span>
								<span>
									{each.node === caseNode && (
										<span
											className="run-tag acc"
											title="the case's node: its recorded input, replayed"
										>
											case
										</span>
									)}
								</span>
							</div>
						);
					})}
				</div>
			) : (
				<p className="faint run-empty-line">
					The sample kept no node's output.
				</p>
			)}
			{sample.calls.length > 0 && (
				<table className="run-calls" data-component="RunCalls">
					<thead>
						<tr>
							<th>call</th>
							<th>model · effort</th>
							<th className="num">cost</th>
							<th className="num">cache read · written</th>
						</tr>
					</thead>
					<tbody>
						{sample.calls.map((call, at) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a sample's calls never move
							<tr key={at}>
								<td>
									<code>{callNameOf(call, at)}</code>
								</td>
								<td className="soft">
									{call.model ?? "model unknown"}
									{call.effort ? ` · ${call.effort}` : ""}
								</td>
								<td className="num">{dollars(call.cost)}</td>
								<td className="num faint">
									{call.cache.read} · {call.cache.write}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
		</div>
	);
}

/** The run screen at a sample's id: read once, a sample never changes. */
export function SampleRunScreen(props: { id: string }) {
	const { reading, retry } = useRetriedRead<SampleRun>(
		sampleRunPathOf(props.id),
		props.id,
	);
	if (!reading)
		return (
			<Loading testId="sample-run-loading" what={`reading ${props.id}…`} />
		);
	if ("problem" in reading && !isNotThere(reading.problem))
		return (
			<ReadProblem
				testId="sample-run-problem"
				what={props.id}
				problem={reading.problem}
				onRetry={retry}
			/>
		);
	if ("problem" in reading)
		return (
			<div className="run-empty" data-testid="sample-run-empty">
				<b>No sample {props.id}</b>
				<span className="faint">
					a sample is made when the agent replays a case on a version
				</span>
			</div>
		);
	return <SampleRunView run={reading.value} />;
}
