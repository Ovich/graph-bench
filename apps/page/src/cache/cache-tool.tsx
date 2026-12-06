// The Cache tool (cost-cache#D20, prototype v17 `cache()`): the meter, the double writes and the rules broken, each
// call's request bar with its outcome, cause and cost, a row opening the call view, then "When each call ran".
// Every number is the read API's; the node filter asks it again with `?node=`, so the meter and the table re-sum there.
import {
	type CacheCall,
	type CacheRun,
	type CallsFrom,
	type DoubleWrite,
	isModelCall,
	missingCostWordsOf,
	noCallWordsOf,
	type RuleBroken,
} from "@graph-bench/contracts";
import { Fragment, useEffect, useRef, useState } from "react";
import {
	type OpenedCall,
	OpenedCallView,
	OutcomeTag,
	useRunCalls,
} from "../calls";
import { dollarsOf, percentOf, tokensOf } from "../lib/amount-words";
import { DenseDollars } from "../lib/dense-dollars";
import { useRowKeys } from "../lib/row-keys";
import { useReadJson } from "../lib/use-read-json";
import { CallTimeline } from "./call-timeline";
import { RequestBar } from "./request-bar";
import "./cache-tool.css";

const cachePathOf = (graphId: string, runName: string, node?: string) =>
	`/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}/cache${node ? `?node=${encodeURIComponent(node)}` : ""}`;

const nodeOf = (call: CacheCall) => call.path.join("/");

export function CacheTool(props: {
	graphId: string;
	runName: string;
	liveSeq: number;
	/** Where the run's calls come from: what a run with no model call says (V4-3). */
	callsFrom: CallsFrom;
	opened?: OpenedCall;
	/** The opened call's address part, `0002`. */
	openedNumber?: string;
	onOpen: (callNumber: string | undefined) => void;
}) {
	const [node, setNode] = useState<string | undefined>(undefined);
	const whole = useReadJson<CacheRun>(
		cachePathOf(props.graphId, props.runName),
		props.liveSeq,
	);
	const filtered = useReadJson<CacheRun>(
		node ? cachePathOf(props.graphId, props.runName, node) : undefined,
		props.liveSeq,
	);
	const reading = node ? filtered : whole;
	const { rows } = useRunCalls(
		props.graphId,
		props.runName,
		undefined,
		props.liveSeq,
	);
	// the stream carries no tools: a call the hook did not see is the one that lacks them (v2-F8)
	const toolsMissing = rows.some(
		(row) =>
			isModelCall(row) &&
			row.capture !== "captured" &&
			row.capture !== "seen by the hook only",
	);
	if (!reading || !whole)
		return (
			<div className="empty" data-testid="cache-reading">
				reading the run's cache…
			</div>
		);
	if ("problem" in reading)
		return (
			<div className="empty" data-testid="cache-read-failed">
				the run's cache could not be read ({reading.problem})
			</div>
		);
	const cache = reading.value;
	const allCalls = "value" in whole ? whole.value.calls : cache.calls;
	return (
		<div className="tool-pad cache-tool" data-testid="cache-tool">
			<section className="tool-card">
				<CacheMeter cache={cache} />
				<NodeFilter
					calls={allCalls}
					node={node}
					onNode={(chosen) => setNode(chosen)}
				/>
			</section>
			{allCalls.length === 0 ? (
				<section className="tool-card">
					<p className="f" data-testid="cache-no-call">
						{noCallWordsOf(props.callsFrom)}
					</p>
				</section>
			) : (
				<>
					<section className="tool-card">
						<h3>
							Cache markers, reads and writes
							<span className="h3n">
								per call · each bar is the request, its blocks in API order
							</span>
						</h3>
						{cache.followedLive ? (
							<CacheLegend toolsMissing={toolsMissing} />
						) : (
							<p className="note" data-testid="cache-not-followed">
								not followed live: no markers, no cause, no timeline
							</p>
						)}
						<CallsTable
							cache={cache}
							opened={props.opened}
							openedNumber={props.openedNumber}
							onOpen={props.onOpen}
						/>
					</section>
					{cache.followedLive && (
						<section className="tool-card">
							<CallTimeline calls={cache.calls} />
						</section>
					)}
				</>
			)}
		</div>
	);
}

function CacheMeter(props: { cache: CacheRun }) {
	const { cache } = props;
	const input = cache.read + cache.written + cache.plain;
	const widthOf = (tokens: number) =>
		`${input > 0 ? (tokens / input) * 100 : 0}%`;
	return (
		<section data-testid="cache-meter">
			<div className="stats">
				<div>
					<b data-testid="cache-share">{percentOf(cache.share)}</b>
					<span>of input read from the cache</span>
				</div>
				<div>
					<b>{tokensOf(cache.read)}</b>
					<span>read</span>
				</div>
				<div>
					<b>{tokensOf(cache.written)}</b>
					<span>written</span>
				</div>
				<div>
					<b>{tokensOf(cache.plain)}</b>
					<span>plain</span>
				</div>
				<div>
					<b
						title={
							cache.cost === null &&
							cache.calls.length > 0 &&
							cache.calls.every((call) => call.outcome === "failed")
								? "failed"
								: undefined
						}
					>
						{dollarsOf(cache.cost)}
					</b>
					<span>cost</span>
				</div>
			</div>
			<div className="sbar">
				<i className="fill-read" style={{ width: widthOf(cache.read) }} />
				<i className="fill-written" style={{ width: widthOf(cache.written) }} />
				<i className="fill-plain" style={{ width: widthOf(cache.plain) }} />
			</div>
			<div className="legend-line">
				<span>
					<span className="k read" />
					read
				</span>
				<span>
					<span className="k written" />
					written
				</span>
				<span>
					<span className="k plain" />
					plain
				</span>
			</div>
			<div className="chips">
				{cache.doubleWrites.map((double) => (
					<DoubleWriteTag key={double.calls.join(",")} double={double} />
				))}
			</div>
			<RulesBroken rules={cache.rulesBroken} />
		</section>
	);
}

function DoubleWriteTag(props: { double: DoubleWrite }) {
	const { double } = props;
	return (
		<span
			className="tg err"
			data-testid="double-write"
			title={`calls ${double.calls.join(", ")} each wrote ${tokensOf(double.prefixTokens)} tokens of the same prefix`}
		>
			parallel double write · {double.calls.join(", ")} ·{" "}
			{tokensOf(double.writtenTwice)} tokens written twice ·{" "}
			{dollarsOf(double.cost)} · fix: {double.fix}
		</span>
	);
}

function RulesBroken(props: { rules: RuleBroken[] }) {
	if (props.rules.length === 0)
		return (
			<p className="f rules" data-testid="rules-broken">
				rules: none broken
			</p>
		);
	return (
		<div className="chips" data-testid="rules-broken">
			{props.rules.map((broken) => (
				<span
					key={`${broken.call} ${broken.rule}`}
					className="tg err"
					title={broken.rule}
				>
					{broken.call} · {broken.rule}: {broken.found}
				</span>
			))}
		</div>
	);
}

/** The node filter, `--node`'s twin: its chips come from the whole run, so a filtered view can go back. */
function NodeFilter(props: {
	calls: CacheCall[];
	node?: string;
	onNode: (node: string | undefined) => void;
}) {
	const counts = new Map<string, number>();
	for (const call of props.calls)
		counts.set(nodeOf(call), (counts.get(nodeOf(call)) ?? 0) + 1);
	return (
		<div className="nodef" data-testid="cache-node-filter">
			<button
				type="button"
				className={props.node ? "" : "on"}
				onClick={() => props.onNode(undefined)}
			>
				all {props.calls.length}
			</button>
			{[...counts].map(([node, count]) => (
				<button
					type="button"
					key={node}
					className={props.node === node ? "on" : ""}
					data-node={node}
					onClick={() => props.onNode(node)}
				>
					{node.replaceAll("/", " › ")} {count}
				</button>
			))}
		</div>
	);
}

export function CacheLegend(props: { toolsMissing: boolean }) {
	return (
		<div className="legend-line" data-testid="cache-legend">
			<span>
				<span className="k read" />
				read from the cache
			</span>
			<span>
				<span className="k written" />
				written to the cache
			</span>
			<span>
				<span className="k plain" />
				not cached
			</span>
			<span>
				<span className="k marker" />
				cache marker: the cached prefix ends here
			</span>
			{props.toolsMissing && (
				<span className="f" data-testid="cache-tools-missing">
					tools not in the stream
				</span>
			)}
		</div>
	);
}

function CallsTable(props: {
	cache: CacheRun;
	opened?: OpenedCall;
	openedNumber?: string;
	onOpen: (callNumber: string | undefined) => void;
}) {
	const widest = Math.max(
		0,
		...props.cache.calls.map(
			(call) => (call.read ?? 0) + (call.written ?? 0) + (call.plain ?? 0),
		),
	);
	const toggle = (number: string) =>
		props.onOpen(props.openedNumber === number ? undefined : number);
	const { selected, select } = useRowKeys(props.cache.calls.length, (at) => {
		const call = props.cache.calls[at];
		if (call) toggle(call.call);
	});
	const rowRefs = useRef<(HTMLTableRowElement | null)[]>([]);
	// A row reached by Tab keeps the focus as j and k move the selection, so the focus ring follows it.
	useEffect(() => {
		const focused = document.activeElement;
		if (
			selected === null ||
			!rowRefs.current.includes(focused as HTMLTableRowElement)
		)
			return;
		rowRefs.current[selected]?.focus();
	}, [selected]);
	return (
		<table className="cache-calls" data-testid="cache-calls">
			<thead>
				<tr>
					<th>#</th>
					<th>call</th>
					<th>request</th>
					<th className="r">cache read</th>
					<th>outcome</th>
					<th className="r">cost</th>
				</tr>
			</thead>
			<tbody>
				{props.cache.calls.map((call, at) => {
					const open = props.openedNumber === call.call;
					return (
						<Fragment key={call.call}>
							<tr
								ref={(row) => {
									rowRefs.current[at] = row;
								}}
								className={open || selected === at ? "row on" : "row"}
								tabIndex={0}
								aria-expanded={open}
								data-testid="cache-call"
								data-call={call.call}
								data-outcome={call.outcome}
								onFocus={() => select(at)}
								onClick={() => toggle(call.call)}
							>
								<td>{call.call}</td>
								<td>{call.path.join(" › ")}</td>
								<td className="rq">
									{props.cache.followedLive && (
										<RequestBar call={call} widest={widest} />
									)}
								</td>
								<td className="r">{tokensOf(call.read)}</td>
								<td className="cause-cell">
									<OutcomeTag call={call} />
									{call.cause && (
										<span
											className={`cause o-${call.outcome.replace(" ", "-")}`}
											data-testid="cache-cause"
										>
											· {call.cause}
										</span>
									)}
								</td>
								<td
									className="r"
									title={
										call.cost.cost === null
											? missingCostWordsOf(call.cost.why)
											: undefined
									}
								>
									<DenseDollars dollars={call.cost.cost} />
								</td>
							</tr>
							{open && (
								<tr className="exp">
									<td colSpan={6}>
										<OpenedCallView opened={props.opened} />
									</td>
								</tr>
							)}
						</Fragment>
					);
				})}
			</tbody>
		</table>
	);
}
