// One call opened inline (calls#D21, prototype v17 `callDetail`): its header, its parameters collapsed, the request as one context, the response.
import type { Block, CallDetail } from "@graph-bench/contracts";

const clockOf = (iso: string) =>
	new Date(iso).toLocaleTimeString([], { hour12: false });
const msOf = (ms: number | undefined) =>
	ms === undefined ? "—" : `${ms.toLocaleString()} ms`;
const countOf = (value: number | undefined) =>
	value === undefined ? "—" : value.toLocaleString();

export function CallView(props: { call: CallDetail }) {
	const { call } = props;
	const { row } = call;
	const fromState = row.source === "state";
	return (
		<div className="callv" data-testid="call-view">
			<div className="callh">
				<div className="callt">
					<b>{row.path.join(" › ") || row.node}</b>
					{row.address && <span className="mu mono">{row.address}</span>}
				</div>
				<div className="callf">
					<Fact name="model" value={row.model ?? "—"} />
					<Fact name="sent" value={row.sentAt ? clockOf(row.sentAt) : "—"} />
					<Fact name="took" value={fromState ? "—" : msOf(row.tookMs)} />
					<Fact name="first token" value={msOf(row.firstTokenMs)} />
					<Fact name="in" value={countOf(row.inputTokens)} />
					<Fact name="out" value={countOf(row.outputTokens)} />
					<Fact name="stop" value={call.stopReason ?? "—"} />
					{row.error && <Fact name="failed" value={row.error} />}
				</div>
			</div>
			<CallParameters call={call} />
			<div className="callb">
				<section className="callreq" aria-label="request">
					<h4>request</h4>
					{fromState ? (
						<p className="f" data-testid="request-missing">
							the request is not in the run's state; a run the bench starts
							carries it
						</p>
					) : (
						<BlockList blocks={call.context} />
					)}
				</section>
				<section className="callans" aria-label="response">
					<h4>response</h4>
					{call.response.length > 0 ? (
						<BlockList blocks={call.response} />
					) : (
						<p className="f">
							{row.state === "answering" ? "answering…" : "no response"}
						</p>
					)}
				</section>
			</div>
		</div>
	);
}

function Fact(props: { name: string; value: string }) {
	return (
		<span>
			{props.name}
			<b>{props.value}</b>
		</span>
	);
}

/** The parameters the stream carries and what it does not (calls#D14), collapsed, the model in its header. */
function CallParameters(props: { call: CallDetail }) {
	const { parameters } = props.call;
	const shown: [string, string][] = [
		["model", parameters.model ?? "—"],
		["provider", parameters.provider ?? "—"],
		["max_tokens", parameters.maxTokens?.toString() ?? "—"],
		["temperature", parameters.temperature?.toString() ?? "—"],
	];
	return (
		<details className="pcard" data-testid="call-parameters">
			<summary>
				<span className="pt">Parameters</span>
				<code>{parameters.model ?? "—"}</code>
			</summary>
			<dl>
				{shown.map(([name, value]) => (
					<div key={name}>
						<dt>{name}</dt>
						<dd>{value}</dd>
					</div>
				))}
			</dl>
			{parameters.notInStream.length > 0 && (
				<p className="f">
					not in the stream: {parameters.notInStream.join(", ")}
				</p>
			)}
		</details>
	);
}

function BlockList(props: { blocks: Block[] }) {
	return (
		<div className="xc">
			{props.blocks.map((block) => (
				<div className="xb" key={block.address} data-testid="call-block">
					<div className="xbh">
						<b className="mono">{block.address}</b>
						<span>{block.role}</span>
						<span>{block.type}</span>
						<span>{block.chars.toLocaleString()} ch</span>
						{block.cacheControl && <span className="bp">▲ cache_control</span>}
					</div>
					<pre>{block.text}</pre>
				</div>
			))}
		</div>
	);
}
