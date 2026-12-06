// The Cache tool (cost-cache#D20, one-design#D1, prototype `oneCache`): the dev-tool frame (title line with the CLI, one bar
// with the node chips and the filter), the share read and the tokens, the double writes and the rules broken, each call's
// request bar with its outcome, cause and cost, a row opening its data, then "When each call ran". Every number is the
// read API's; the node chips ask it again with `?node=`, so the stats and the rows re-sum there.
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
import { useState } from "react";
import {
	type OpenedCall,
	OpenedCallView,
	OutcomeTag,
	useRunCalls,
} from "../calls";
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
import { CallTimeline } from "./call-timeline";
import { RequestBar } from "./request-bar";
import "./cache-tool.css";

const CALL_COLUMNS =
	"44px minmax(160px,1fr) minmax(200px,2fr) 70px 70px 70px minmax(210px,1.4fr) 84px 64px";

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
	const open = useOpenRows();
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
		(row) => isModelCall(row) && row.capture !== "exact",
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
	const address = `${props.graphId}/${props.runName}`;
	return (
		<DevTool
			name="cache"
			className="cache-tool"
			testId="cache-tool"
			header={{
				title: "Cache",
				sub: "what the cache read and wrote, per call · when each call ran",
				cli: `gbench show ${address} --cache${node ? ` --node ${node}` : ""}`,
			}}
			context={`${address} · ${cache.calls.length} of ${allCalls.length} calls · ${percentOf(cache.share)} read`}
			placeholder="filter calls"
			extra={
				<NodeFilter
					calls={allCalls}
					node={node}
					onNode={(chosen) => setNode(chosen)}
				/>
			}
		>
			{(filter) => (
				<div className="dt-pane" data-component="cache-tool">
					<CacheStats cache={cache} />
					{allCalls.length === 0 ? (
						<p className="f dt-note" data-testid="cache-no-call">
							{noCallWordsOf(props.callsFrom)}
						</p>
					) : (
						<>
							{cache.followedLive ? (
								<CacheLegend toolsMissing={toolsMissing} />
							) : (
								<p className="note dt-note" data-testid="cache-not-followed">
									not followed live: no markers, no cause, no timeline
								</p>
							)}
							<div className="dt-section">
								calls <span className="f">each request against the cache</span>
							</div>
							<DevHead
								columns={CALL_COLUMNS}
								names={[
									"#",
									"node",
									"request",
									"r:read",
									"r:written",
									"r:plain",
									"outcome",
									"r:cost",
									"",
								]}
							/>
							<CallsList
								cache={cache}
								address={address}
								filter={filter}
								open={open}
								opened={props.opened}
								openedNumber={props.openedNumber}
								onOpen={props.onOpen}
							/>
							{cache.followedLive && (
								<CallTimeline
									calls={cache.calls.filter((call) =>
										matchesFilter(filter, call.call, nodeOf(call)),
									)}
									address={address}
									open={open}
								/>
							)}
						</>
					)}
					<div className="dt-foot">
						{cache.calls.length} calls · read {tokensOf(cache.read)} · written{" "}
						{tokensOf(cache.written)} · not cached {tokensOf(cache.plain)}
					</div>
				</div>
			)}
		</DevTool>
	);
}

function CacheStats(props: { cache: CacheRun }) {
	const { cache } = props;
	return (
		<section data-testid="cache-meter">
			<div
				className="dt-stats"
				data-testid="cache-stats"
				data-component="cache-stats"
			>
				<span>
					<b data-testid="cache-share">{percentOf(cache.share)}</b> of input
					read from the cache
				</span>
				<span>
					<b>{tokensOf(cache.read)}</b> read
				</span>
				<span>
					<b>{tokensOf(cache.written)}</b> written
				</span>
				<span>
					<b>{tokensOf(cache.plain)}</b> not cached
				</span>
				<span>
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
					</b>{" "}
					cost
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

/** The node chips in the bar, `--node`'s twin: they come from the whole run, so a filtered view can go back. */
function NodeFilter(props: {
	calls: CacheCall[];
	node?: string;
	onNode: (node: string | undefined) => void;
}) {
	const counts = new Map<string, number>();
	for (const call of props.calls)
		counts.set(nodeOf(call), (counts.get(nodeOf(call)) ?? 0) + 1);
	return (
		<span
			className="dt-chips"
			data-testid="cache-node-filter"
			data-component="cache-node-filter"
		>
			{[...counts].map(([node, count]) => (
				<button
					type="button"
					key={node}
					className="dt-chip"
					aria-pressed={props.node === node}
					data-node={node}
					onClick={() => props.onNode(props.node === node ? undefined : node)}
				>
					{node.replaceAll("/", " › ")} <b>{count}</b>
				</button>
			))}
		</span>
	);
}

export function CacheLegend(props: { toolsMissing: boolean }) {
	return (
		<div
			className="legend-line"
			data-testid="cache-legend"
			data-component="cache-legend"
		>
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

function CallsList(props: {
	cache: CacheRun;
	address: string;
	filter: string;
	open: ReturnType<typeof useOpenRows>;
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
	const shown = props.cache.calls.filter((call) =>
		matchesFilter(
			props.filter,
			call.call,
			nodeOf(call),
			call.outcome,
			call.cause ?? "",
		),
	);
	return (
		<div
			className="dt-list"
			data-testid="cache-calls"
			data-component="cache-calls"
		>
			{shown.map((call) => {
				const callOpen = props.openedNumber === call.call;
				return (
					<div key={call.call} data-call-lines={call.call}>
						<DevLine
							id={`cache-c-${call.call}`}
							columns={CALL_COLUMNS}
							address={`${props.address}/${call.call}:cache`}
							value={call}
							open={props.open.isOpen(`call:${call.call}`)}
							onToggle={() => props.open.toggle(`call:${call.call}`)}
							testId="cache-call"
							attributes={{
								"data-call": call.call,
								"data-outcome": call.outcome,
							}}
						>
							<code className="f">{call.call}</code>
							<code className="dt-key">{call.path.join(" › ")}</code>
							<span className="rq">
								{props.cache.followedLive && (
									<RequestBar call={call} widest={widest} />
								)}
							</span>
							<code className="r">{tokensOf(call.read)}</code>
							<code className="r">{tokensOf(call.written)}</code>
							<code className="r">{tokensOf(call.plain)}</code>
							<span className="cause-cell">
								<OutcomeTag call={call} />
								{call.cause && (
									<span
										className={`cause o-${call.outcome.replace(" ", "-")}`}
										data-testid="cache-cause"
									>
										· {call.cause}
									</span>
								)}
							</span>
							<code
								className="r"
								title={
									call.cost.cost === null
										? missingCostWordsOf(call.cost.why)
										: undefined
								}
							>
								<DenseDollars dollars={call.cost.cost} />
							</code>
							<button
								type="button"
								className="dt-go"
								aria-pressed={callOpen}
								title="the call itself: its request and its reply"
								onClick={() => props.onOpen(callOpen ? undefined : call.call)}
							>
								call ›
							</button>
						</DevLine>
						{callOpen && (
							<div className="dt-call">
								<OpenedCallView opened={props.opened} />
							</div>
						)}
					</div>
				);
			})}
		</div>
	);
}
