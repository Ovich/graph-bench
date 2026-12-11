// The Cache tool (cost-cache#D20, one-design#D1, prototype `oneCache`): the dev-tool frame (title, one bar with the
// node chips and the filter), four figures, then `cache-chart`: one row per call in call order, its bar on the run's
// clock (`cache-phase-bar`) or, in the `calls` view (the default), its input by tokens (`cache-prompt-bar`), its cost; a row opens its data, its number opens the call. Every number is the read API's;
// the node chips ask it again with `?node=`, so the figures and the rows re-sum there.
import {
	type CacheCall,
	type CacheRun,
	type CallsFrom,
	missingCostWordsOf,
	noCallWordsOf,
} from "@graph-bench/contracts";
import { type ReactNode, useState } from "react";
import { type OpenedCall, OpenedCallView } from "../calls";
import { dollarsOf, percentOf, tokensOf } from "../lib/amount-words";
import { DenseDollars } from "../lib/dense-dollars";
import {
	columnsOf,
	DevLine,
	DevTool,
	matchesFilter,
	useOpenRows,
} from "../lib/dev-tool";
import { useReadJson } from "../lib/use-read-json";
import {
	clockOf,
	PhaseBar,
	PromptBar,
	type RunClock,
	widestInputOf,
} from "./phase-bar";
import "./cache-tool.css";

const CHART_COLUMNS =
	"44px minmax(130px,1fr) minmax(240px,3fr) minmax(240px,3fr) 64px";

/** The lanes: `calls`, each input from the same left edge by tokens; `timeline`, each call on the run's clock. Both show
 * side by side; a narrow page shows the one the toggle picks. */
type CacheView = "calls" | "timeline";
const CACHE_VIEWS: CacheView[] = ["calls", "timeline"];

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
	const [view, setView] = useState<CacheView>("calls");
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
			header={{ title: "Cache" }}
			context={`${address}${node ? ` · ${cache.calls.length} of ${allCalls.length} calls` : ""}`}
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
				<div
					className={`dt-pane cache-view-${view}`}
					data-component="cache-tool"
				>
					<CacheStats cache={cache}>
						<ViewToggle view={view} onView={setView} />
					</CacheStats>
					{allCalls.length === 0 ? (
						<p className="f dt-note" data-testid="cache-no-call">
							{noCallWordsOf(props.callsFrom)}
						</p>
					) : (
						<CacheChart
							cache={cache}
							clock={clockOf(allCalls)}
							widest={widestInputOf(allCalls)}
							address={address}
							filter={filter}
							open={open}
							opened={props.opened}
							openedNumber={props.openedNumber}
							onOpen={props.onOpen}
						/>
					)}
				</div>
			)}
		</DevTool>
	);
}

/** The four figures (prototype `cache-stats`): read share, what reads saved, the write premium, the calls that missed. */
function CacheStats(props: { cache: CacheRun; children: ReactNode }) {
	const { cache } = props;
	const missed = cache.calls.filter((call) => call.outcome === "plain").length;
	const figures: [string, string, string][] = [
		[percentOf(cache.share), "read", "share of input read from the cache"],
		[
			dollarsOf(cache.saved),
			"saved",
			"what reads saved against the full input price",
		],
		[
			dollarsOf(cache.onWrites),
			"on writes",
			"the write premium paid over the input price",
		],
		[String(missed), "missed", "calls that neither read nor wrote the cache"],
	];
	return (
		<div
			className="dt-stats cache-stats"
			data-testid="cache-stats"
			data-component="cache-stats"
		>
			{figures.map(([value, label, title]) => (
				<span key={label} title={title}>
					<b data-testid={`cache-${label.replace(" ", "-")}`}>{value}</b>{" "}
					{label}
				</span>
			))}
			<span className="dt-grow" />
			{props.children}
		</div>
	);
}

/** `cache-view-toggle`: calls | timeline. */
function ViewToggle(props: {
	view: CacheView;
	onView: (view: CacheView) => void;
}) {
	return (
		<span className="cache-view-toggle" data-component="cache-view-toggle">
			{CACHE_VIEWS.map((each) => (
				<button
					type="button"
					key={each}
					aria-pressed={props.view === each}
					data-testid={`cache-view-${each}`}
					onClick={() => props.onView(each)}
				>
					{each}
				</button>
			))}
		</span>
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

/** A call's findings for its tooltip: the double write it is part of, the rules its markers break. */
function notesOf(cache: CacheRun, call: CacheCall): string[] {
	return [
		...cache.doubleWrites
			.filter((double) => double.calls.includes(call.call))
			.map(
				(double) =>
					`double write with ${double.calls.filter((each) => each !== call.call).join(", ")} · ${double.fix}`,
			),
		...cache.rulesBroken
			.filter((broken) => broken.call === call.call)
			.map((broken) => `${broken.rule}: ${broken.found}`),
	];
}

function LanesHead(props: { clock?: RunClock; widest: number }) {
	const span = props.clock?.spanMs ?? 0;
	return (
		<div className="dt-head cache-chart-head" style={columnsOf(CHART_COLUMNS)}>
			<span />
			<span>#</span>
			<span>node</span>
			<span
				className="lane-calls"
				title={`each call's input from the same left edge, to scale by tokens (0 → ${tokensOf(props.widest)})`}
			>
				calls
			</span>
			<span
				className="lane-timeline"
				title={`each call on the run's clock (0 → ${(span / 1000).toFixed(1)} s)`}
			>
				timeline
			</span>
			<span className="r">cost</span>
		</div>
	);
}

/** `cache-chart`: one row per call in call order, oldest first. */
function CacheChart(props: {
	cache: CacheRun;
	clock?: RunClock;
	widest: number;
	address: string;
	filter: string;
	open: ReturnType<typeof useOpenRows>;
	opened?: OpenedCall;
	openedNumber?: string;
	onOpen: (callNumber: string | undefined) => void;
}) {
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
		<>
			<LanesHead clock={props.clock} widest={props.widest} />
			<div
				className="dt-list cache-chart"
				data-testid="cache-chart"
				data-component="cache-chart"
			>
				{shown.map((call) => {
					const callOpen = props.openedNumber === call.call;
					return (
						<div key={call.call} data-call-lines={call.call}>
							<DevLine
								id={`cache-c-${call.call}`}
								columns={CHART_COLUMNS}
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
								<button
									type="button"
									className="f cache-open"
									aria-pressed={callOpen}
									title="open the call"
									onClick={(event) => {
										event.stopPropagation();
										props.onOpen(callOpen ? undefined : call.call);
									}}
								>
									{call.call}
								</button>
								<code className="dt-key">{call.path.join(" › ")}</code>
								<span className="cache-lane lane-calls">
									<PromptBar
										call={call}
										widest={props.widest}
										notes={notesOf(props.cache, call)}
									/>
								</span>
								<span className="cache-lane lane-timeline">
									{props.clock && (
										<PhaseBar
											call={call}
											clock={props.clock}
											notes={notesOf(props.cache, call)}
										/>
									)}
								</span>
								<code
									className="r cache-cost"
									title={
										call.cost.cost === null
											? missingCostWordsOf(call.cost.why)
											: undefined
									}
								>
									<DenseDollars dollars={call.cost.cost} />
								</code>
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
			{shown.length === 0 && (
				<div className="dt-none">
					no row matches “<b>{props.filter}</b>”
				</div>
			)}
		</>
	);
}
