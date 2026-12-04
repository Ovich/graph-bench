// One call opened inline (calls#D21, prototype v17 `callDetail`): its header with the model and a parameters button,
// its facts, then the context collapsed beside the response.
import { type Block, type CallDetail, isLiveRow } from "@graph-bench/contracts";
import { useState } from "react";
import { dollarsOf, MISSING, tokensOf } from "../lib/amount-words";
import "./call-view.css";

const clockOf = (iso: string) =>
	new Date(iso).toLocaleTimeString([], { hour12: false });
const msOf = (ms: number | undefined) =>
	ms === undefined ? "—" : `${ms.toLocaleString()} ms`;
const countOf = (value: number | undefined) =>
	value === undefined ? "—" : value.toLocaleString();
const blocksCountOf = (blocks: Block[]) =>
	`${blocks.length} block${blocks.length === 1 ? "" : "s"}`;

/** The call's model; a state call whose state kept none says so, as its row does (US4, U21, V4-4). */
const modelOf = (call: CallDetail) =>
	call.parameters.model ??
	call.row.model ??
	(call.row.source === "state" ? "not in state" : "—");

export function CallView(props: { call: CallDetail }) {
	const { call } = props;
	const { row } = call;
	const fromState = row.source === "state";
	const [parametersOpen, setParametersOpen] = useState(false);
	return (
		<div className="callv" data-testid="call-view">
			<div className="callh">
				<div className="callt">
					<b>{row.path.join(" › ") || row.node}</b>
					<code className="callmodel">{modelOf(call)}</code>
					<button
						type="button"
						className="pbtn"
						aria-expanded={parametersOpen}
						title="all the call's parameters"
						data-testid="call-parameters-button"
						onClick={() => setParametersOpen((open) => !open)}
					>
						parameters <span aria-hidden="true">▾</span>
					</button>
					{row.address && <span className="mu mono">{row.address}</span>}
				</div>
				{parametersOpen && <CallParameters call={call} />}
				<div className="callf">
					<Fact name="sent" value={row.sentAt ? clockOf(row.sentAt) : "—"} />
					<Fact name="took" value={fromState ? "—" : msOf(row.tookMs)} />
					<Fact name="first token" value={msOf(row.firstTokenMs)} />
					<Fact name="in" value={countOf(row.inputTokens)} />
					<Fact name="cache read" value={tokensOf(row.read)} />
					<Fact name="cache written" value={writtenWordsOf(call)} />
					<Fact name="out" value={countOf(row.outputTokens)} />
					<Fact name="cost" value={costWordsOf(call)} />
					<Fact name="stop" value={call.stopReason ?? "—"} />
					{row.error && <Fact name="failed" value={row.error} />}
					{call.cause && <Fact name="cause" value={call.cause} />}
					{call.outputFrom === "provider" && (
						<span className="f" data-testid="output-from-provider">
							output from the provider's usage
						</span>
					)}
				</div>
			</div>
			<div className="callb">
				<section className="callreq" aria-label="request">
					{fromState ? (
						<p className="f" data-testid="request-missing">
							the request is not in the run's state; a run the bench starts
							carries it
						</p>
					) : (
						<details className="xc ctx" data-testid="call-context">
							<summary className="xch">
								<span className="xcl">Context</span>
								<span className="xcn">
									{blocksCountOf(call.context)} · in {countOf(row.inputTokens)}
								</span>
							</summary>
							<BlockList blocks={call.context} />
						</details>
					)}
				</section>
				<section className="callans" aria-label="response">
					{call.response.length > 0 ? (
						<div className="xc">
							<BlockList blocks={call.response} />
						</div>
					) : (
						<p className="f">{isLiveRow(row) ? "answering…" : "no response"}</p>
					)}
				</section>
			</div>
		</div>
	);
}

/** Cache written with its split, or "split not reported" (cost-cache#D21). */
function writtenWordsOf(call: CallDetail): string {
	const written = call.row.written;
	if (written === null || written === undefined) return MISSING;
	if (written === 0 || !call.split) return tokensOf(written);
	if (call.split === "not reported")
		return `${tokensOf(written)} · split not reported`;
	return `${tokensOf(written)} · 5m ${tokensOf(call.split.fiveMin)} · 1h ${tokensOf(call.split.oneHour)}`;
}

/** The cost, or its why when it has none (cost-cache §6). */
const costWordsOf = (call: CallDetail): string =>
	call.row.cost === null || call.row.cost === undefined
		? (call.costWhy ?? MISSING)
		: dollarsOf(call.row.cost);

function Fact(props: { name: string; value: string }) {
	return (
		<span>
			{props.name}
			<b>{props.value}</b>
		</span>
	);
}

/** The parameters the stream carries and what it does not (calls#D14), shown when the header's button opens them. */
function CallParameters(props: { call: CallDetail }) {
	const { parameters } = props.call;
	const shown: [string, string][] = [
		["model", modelOf(props.call)],
		["provider", parameters.provider ?? "—"],
		["max_tokens", parameters.maxTokens?.toString() ?? "—"],
		["temperature", parameters.temperature?.toString() ?? "—"],
	];
	return (
		<div className="ppanel" data-testid="call-parameters">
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
		</div>
	);
}

function BlockList(props: { blocks: Block[] }) {
	return props.blocks.map((block) => (
		<details className="xb" key={block.address} open data-testid="call-block">
			<summary className="xbh">
				<b>{block.role}</b>
				<span className="mono">{block.address}</span>
				<span>{block.type}</span>
				<span>{block.chars.toLocaleString()} ch</span>
				{block.cacheControl && <span className="bp">▲ cache_control</span>}
			</summary>
			<pre>{block.text}</pre>
		</details>
	));
}
