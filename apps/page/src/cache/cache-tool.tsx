// The Cache tool, from the views prototype's `oneCache`: one row per call, its prompt from one left edge to scale by
// tokens (read, written, not cached, the markers), so a shared prefix lines up down the rows, and beside it the same
// call on the run's clock. Both lanes show at every width. A row that did not simply read says why, in words.
import {
	type CacheCall,
	type CacheRun,
	causeWordsOf,
	missingCostWordsOf,
	noCallWordsOf,
} from "@graph-bench/contracts";
import { useMemo, useState } from "react";
import { type OpenedCall, OpenedCallView } from "../calls";
import { dollarsOf, percentOf, tokensOf } from "../lib/amount-words";
import {
	ClockGrid,
	ClockHead,
	clockWords,
	RunStrip,
	type StripItem,
} from "../lib/clock";
import { ColumnDollars, decimalsOf } from "../lib/column-dollars";
import { NameCell, useNameColumn } from "../lib/name-cell";
import { NodeFilter } from "../lib/node-filter";
import {
	Fact,
	Key,
	matchesFilter,
	ToolPage,
	ToolRow,
	useToolList,
} from "../lib/tool-page";
import { useReadJson } from "../lib/use-read-json";
import {
	clockOf,
	firstChunkOf,
	inputOf,
	mainPartOf,
	markersOf,
	PhaseBar,
	PromptBar,
	type RunClock,
	widestInputOf,
} from "./phase-bar";
import "./cache-tool.css";
import { Loading } from "../lib/loading";

const cachePathOf = (graphId: string, runName: string, node?: string) =>
	`/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}/cache${node ? `?node=${encodeURIComponent(node)}` : ""}`;

const nodeOf = (call: CacheCall) => call.path.join("/");

export function CacheTool(props: {
	graphId: string;
	runName: string;
	liveSeq: number;
	/** Where the run's calls come from and whether it goes on: what a run with no model call says (V4-3, V3-11). */
	run: Parameters<typeof noCallWordsOf>[0];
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
	const reading = node ? (filtered ?? whole) : whole;
	if (!reading || !whole)
		return <Loading testId="cache-reading" what="reading the run's cache…" />;
	if ("problem" in reading)
		return (
			<div className="empty" data-testid="cache-read-failed">
				the run's cache could not be read ({reading.problem})
			</div>
		);
	const cache = reading.value;
	const allCalls = "value" in whole ? whole.value.calls : cache.calls;
	const opened = cache.calls.find((call) => call.call === props.openedNumber);
	return (
		<ToolPage
			name="cache"
			facts={<CacheFacts cache={cache} />}
			placeholder="Filter calls"
			extra={
				<NodeFilter
					steps={[...Map.groupBy(allCalls, nodeOf)].map(([key, of]) => ({
						graphId: props.graphId,
						path: key.split("/"),
						calls: of.length,
					}))}
					node={node && `${props.graphId}/${node}`}
					onNode={(key) => setNode(key?.slice(props.graphId.length + 1))}
				/>
			}
			items={(filter) =>
				cache.calls.filter((call) =>
					matchesFilter(
						filter,
						call.call,
						nodeOf(call),
						outcomeTextOf(call),
						causeWordsOf(call) ?? "",
					),
				)
			}
			keyOf={(call) => call.call}
			opened={opened}
			onOpen={(call) => props.onOpen(call?.call)}
			pane={{
				label: "the call opened",
				title: (call) => (
					<>
						<span>{call.path.join(" › ")}</span>
						<small>{call.call}</small>
					</>
				),
				body: (call) => (
					<>
						<CacheOfCall cache={cache} call={call} />
						<OpenedCallView opened={props.opened} withoutCache />
					</>
				),
			}}
		>
			{(shown, filter) =>
				allCalls.length === 0 ? (
					<div className="empty" data-testid="cache-no-call">
						{noCallWordsOf(props.run)}
					</div>
				) : (
					<CacheChart
						cache={cache}
						shown={shown}
						run={clockOf(allCalls)}
						widest={widestInputOf(allCalls)}
						address={`${props.graphId}/${props.runName}`}
						filter={filter}
						openedNumber={props.openedNumber}
						onOpen={props.onOpen}
					/>
				)
			}
		</ToolPage>
	);
}

/** Read share, what the cache saved once its extra writes are paid, the calls it did nothing for. A fact at zero is not said. */
function CacheFacts(props: { cache: CacheRun }) {
	const { cache } = props;
	const missed = cache.calls.filter((call) => call.outcome === "plain").length;
	const failed = cache.calls.filter((call) => call.outcome === "failed").length;
	const saved = cache.saved ?? 0;
	const extra = cache.onWrites ?? 0;
	return (
		<>
			<Fact
				lead
				value={percentOf(cache.share)}
				label="of input read from the cache"
				testId="cache-read"
			/>
			{saved > extra ? (
				<Fact
					value={dollarsOf(saved - extra)}
					label={
						extra > 0
							? `saved, the extra ${dollarsOf(extra)} for writes deducted`
							: "saved"
					}
					title={`reads saved ${dollarsOf(saved)} against the full input price; writing to the cache cost ${dollarsOf(extra)} more than plain input`}
					testId="cache-saved"
				/>
			) : (
				extra > 0 && (
					<Fact
						value={dollarsOf(extra - saved)}
						label="more than with no cache"
						title={`writing to the cache cost ${dollarsOf(extra)} more than plain input; reads saved ${dollarsOf(saved)}`}
						testId="cache-saved"
					/>
				)
			)}
			{missed > 0 && (
				<Fact
					value={missed}
					label={missed === 1 ? "call not cached" : "calls not cached"}
					title="neither read from the cache nor written to it"
					testId="cache-missed"
				/>
			)}
			{failed > 0 && <Fact value={failed} label="failed" tone="err" />}
		</>
	);
}

/** The bench's double write, by the first call of its group. */
const doubleWordsOf = (
	cache: CacheRun,
	call: CacheCall,
): string | undefined => {
	const first = cache.doubleWrites.find((double) =>
		double.calls.slice(1).includes(call.call),
	)?.calls[0];
	return first ? `double write with ${first}` : undefined;
};

/** What the double write this call is in cost, the group's own figures as the CLI says them: `≈ 3,522 tokens written twice, $0.00044`. */
export const doubleCostWordsOf = (
	cache: CacheRun,
	call: CacheCall,
): string | undefined => {
	const group = cache.doubleWrites.find((double) =>
		double.calls.includes(call.call),
	);
	if (!group) return undefined;
	return [
		`${group.approximate ? "≈ " : ""}${tokensOf(group.writtenTwice)} tokens written twice${group.calls.length > 2 ? ` by the group of ${group.calls.length}` : ""}`,
		group.cost === null ? undefined : dollarsOf(group.cost),
	]
		.filter((words) => words !== undefined)
		.join(", ");
};

const ruleWordsOf = (cache: CacheRun, call: CacheCall): string[] =>
	cache.rulesBroken
		.filter((broken) => broken.call === call.call)
		.map((broken) => `${broken.rule}: ${broken.found}`);

/** `read 5,520, wrote 16,160`: a prompt the cache held only up to a point. */
const partialWordsOf = (call: CacheCall): string | undefined =>
	call.read && call.written
		? `read ${tokensOf(call.read)}, wrote ${tokensOf(call.written)}`
		: undefined;

/** A call's outcome as text: what neither read nor wrote is `not cached`, as on the CLI. */
const outcomeTextOf = (call: CacheCall) =>
	call.outcome === "plain" ? "not cached" : call.outcome;

/** Why a call is not a plain read, in the bench's words. */
const reasonOf = (cache: CacheRun, call: CacheCall): string | undefined => {
	if (call.outcome === "failed") return call.error ?? "failed";
	if (call.outcome === "double write") return doubleWordsOf(cache, call);
	return causeWordsOf(call) ?? undefined;
};

/** A prompt the cache held only the smaller part of. */
const wroteMost = (call: CacheCall) => (call.written ?? 0) > (call.read ?? 0);

/** What stays on a narrow row, whatever its width: the figures of a partial read and a double write's reason; a first write's reason goes first. */
export const keptWordsOf = (cache: CacheRun, call: CacheCall): string[] =>
	[
		call.read && wroteMost(call) ? partialWordsOf(call) : undefined,
		call.outcome === "double write" ? doubleWordsOf(cache, call) : undefined,
	].filter((words) => words !== undefined);

/**
 * A row's remarks: what the bench says of it; beside a read, the figures first. A call that read most of its prompt is
 * quiet here, a conversation writing its last turn at every call: its pane says the same.
 */
function remarksOf(cache: CacheRun, call: CacheCall): string[] {
	if (call.read && !wroteMost(call)) return [];
	// the figures first: where one of the two must go it is the reason, which the pane and the row's title hold
	return [partialWordsOf(call), reasonOf(cache, call)].filter(
		(words) => words !== undefined,
	);
}

/** A call's two measured times on the strip: its wait, in its prompt's main fill, then its answer. */
function stripPartsOf(call: CacheCall): StripItem["parts"] {
	const timing = call.timing;
	if (call.outcome === "failed") return [{ share: 1, fill: "var(--err)" }];
	if (!timing) return [];
	const end = timing.endedMs ?? timing.sentMs;
	const first = firstChunkOf(timing) ?? end;
	const wait =
		end > timing.sentMs ? (first - timing.sentMs) / (end - timing.sentMs) : 1;
	const main = mainPartOf(call);
	return [
		{ share: wait, fill: `var(--${main})`, edge: main === "plain" },
		{ share: 1 - wait, fill: "var(--answer)" },
	];
}

/** One row per call in call order, oldest first. */
function CacheChart(props: {
	cache: CacheRun;
	shown: CacheCall[];
	run?: RunClock;
	widest: number;
	address: string;
	filter: string;
	openedNumber?: string;
	onOpen: (callNumber: string | undefined) => void;
}) {
	const { cache, run, shown } = props;
	const spanMs = run?.spanMs ?? 1;
	const origin = run?.originMs ?? 0;
	const {
		ref: scroller,
		width,
		long,
		lane,
		inView,
		toMoment,
	} = useToolList({
		rowCount: shown.length,
		opened: props.openedNumber,
		spanMs,
	});
	const items = useMemo(
		(): StripItem[] =>
			cache.calls.flatMap((call) =>
				call.timing
					? [
							{
								id: call.call,
								fromMs: call.timing.sentMs - origin,
								toMs: (call.timing.endedMs ?? origin + spanMs) - origin,
								parts: stripPartsOf(call),
								title: [
									call.call,
									call.path.join(" › "),
									partialWordsOf(call) ?? outcomeTextOf(call),
									reasonOf(cache, call),
								]
									.filter(Boolean)
									.join(" · "),
							},
						]
					: [],
			),
		[cache, origin, spanMs],
	);
	const names = useMemo(() => shown.map((call) => call.path), [shown]);
	const remarks = useMemo(
		() => shown.map((call) => remarksOf(cache, call)),
		[cache, shown],
	);
	const kept = useMemo(
		() => shown.flatMap((call) => keptWordsOf(cache, call)),
		[cache, shown],
	);
	const column = useNameColumn(
		names,
		remarks.map((words) => words.join("   ")),
		width,
		kept,
	);
	const decimals = decimalsOf(cache.calls.map((call) => call.cost.cost));
	const drawn: RunClock | undefined = run && {
		...run,
		fromMs: origin + lane.fromMs,
		spanMs: lane.toMs - lane.fromMs || 1,
	};
	const failed = cache.calls.some((call) => call.outcome === "failed");
	return (
		<>
			{long && items.length > 0 && (
				<RunStrip
					items={items}
					spanMs={spanMs}
					shown={inView}
					picked={props.openedNumber}
					label={`${items.length} calls over ${clockWords(spanMs)}`}
					onPick={(call) => props.onOpen(call)}
					onMoment={toMoment}
				/>
			)}
			<Key
				parts={[
					["var(--read)", "read"],
					["var(--written)", "written"],
					["var(--plain)", "not cached"],
					["var(--answer)", "answering"],
					...(failed ? [["var(--err)", "failed"] as [string, string]] : []),
				]}
			>
				<span>
					<i className="line" />
					cache marker
				</span>
			</Key>
			<div
				className="dt-pane list cache-list"
				ref={scroller}
				style={column.style}
				data-testid="cache-chart"
				data-component="cache-chart"
			>
				<div className="dt-head cache-chart-head">
					<span>call</span>
					<span>step</span>
					<span
						className="lane-calls"
						title="each prompt from the same left edge, to scale by tokens"
					>
						prompt tokens, 0 to {tokensOf(props.widest)}
					</span>
					<span className="lane-timeline">
						<ClockHead lane={lane} whole={!long} />
					</span>
					<span className="r cache-in">tokens in</span>
					<span className="r">cost</span>
				</div>
				<div className="dt-list">
					{shown.map((call, index) => {
						const open = props.openedNumber === call.call;
						const timing = call.timing;
						const said = remarks[index] ?? [];
						return (
							<ToolRow
								key={call.call}
								id={`cache-c-${call.call}`}
								className={open ? "dt-row cache-row open" : "dt-row cache-row"}
								address={`${props.address}/${call.call}:cache`}
								value={call}
								expanded={open}
								testId="cache-call"
								attributes={{
									"data-call": call.call,
									"data-open-key": call.call,
									"data-outcome": call.outcome,
									"data-from": timing
										? String(timing.sentMs - origin)
										: undefined,
									"data-to": timing
										? String((timing.endedMs ?? origin + spanMs) - origin)
										: undefined,
								}}
								onOpen={() => props.onOpen(open ? undefined : call.call)}
							>
								<span className="calls-n">{call.call}</span>
								<NameCell
									path={call.path}
									parents={column.parents}
									title={[call.path.join(" › "), ...said].join(" · ")}
								>
									{said.map((words) => (
										<span
											key={words}
											className={
												call.outcome === "failed" ? "remark err" : "remark"
											}
										>
											{words}
										</span>
									))}
								</NameCell>
								<span className="lane-calls">
									<PromptBar
										call={call}
										widest={props.widest}
										notes={ruleWordsOf(cache, call)}
									/>
								</span>
								<span className="lane-timeline clock-lane">
									<ClockGrid lane={lane} />
									{drawn && <PhaseBar call={call} clock={drawn} />}
								</span>
								<span className="r cache-in">{tokensOf(call.input)}</span>
								<span className="r">
									<ColumnDollars
										dollars={call.cost.cost}
										decimals={decimals}
										missing={missingCostWordsOf(call.cost.why)}
									/>
								</span>
							</ToolRow>
						);
					})}
				</div>
				{shown.length === 0 && (
					<div className="dt-none">
						No call matches <b>{props.filter}</b>.
					</div>
				)}
			</div>
		</>
	);
}

/**
 * Where reading stopped, when the request itself says it: the tokens read end where one of its own markers stands, so
 * the block after that marker is the first one read anew. Elsewhere the place is not known, and nothing is said.
 */
function readStopOf(call: CacheCall): string | undefined {
	const input = inputOf(call);
	const chars = call.blocks.reduce((sum, block) => sum + block.chars, 0);
	if (!call.read || !call.written || !input || !chars) return undefined;
	const at = call.read / input;
	const marker = call.markers.find(({ block }) => {
		const upTo = call.blocks
			.slice(0, block + 1)
			.reduce((sum, each) => sum + each.chars, 0);
		return Math.abs(upTo / chars - at) < 0.03;
	});
	const next = marker && call.blocks[marker.block + 1];
	return next
		? `Read up to ${call.blocks[marker.block]?.address}; written from ${next.address} on.`
		: undefined;
}

/** What the cache did for a call, as its pane's title: the figures themselves when it held part of the prompt. */
function titleOfCall(call: CacheCall): string {
	if (call.outcome === "failed") return "Failed";
	if (call.outcome === "no usage") return "No usage reported";
	const partial = partialWordsOf(call);
	if (partial) return partial;
	if (call.read) return `read ${tokensOf(call.read)}`;
	return call.written ? `wrote ${tokensOf(call.written)}` : "not cached";
}

/** The opened call's cache facts: its prompt at full width with each part's tokens, its markers, what the bench found. */
function CacheOfCall(props: { cache: CacheRun; call: CacheCall }) {
	const { call } = props;
	const input = inputOf(call);
	const marks = markersOf(call);
	const stop = readStopOf(call);
	const why = reasonOf(props.cache, call);
	const doubleCost = doubleCostWordsOf(props.cache, call);
	const notes = ruleWordsOf(props.cache, call);
	const split =
		typeof call.split === "object" && (call.written ?? 0) > 0
			? [
					call.split.fiveMin > 0 ? "kept 5 min" : "",
					call.split.oneHour > 0 ? "kept 1 h" : "",
				]
					.filter(Boolean)
					.join(", ")
			: "";
	const parts: [string, string, number | null, string][] = [
		["var(--read)", "read", call.read, ""],
		["var(--written)", "written", call.written, split],
		["var(--plain)", "not cached", call.plain, ""],
	];
	return (
		<section className="cacheof" data-component="call-cache">
			<p>
				<b>{titleOfCall(call)}</b>
				{why && <span> {why}</span>}
				{doubleCost && <span> · {doubleCost}</span>}
			</p>
			{input > 0 && (
				<>
					<PromptBar call={call} widest={input} notes={notes} />
					<dl>
						{parts.map(([fill, name, tokens, aside]) => (
							<div key={name}>
								<dt>
									<i
										className={name === "not cached" ? "edge" : undefined}
										style={{ background: fill }}
									/>
									{name}
								</dt>
								<dd>
									<b>{tokensOf(tokens)}</b>{" "}
									{tokens !== null && percentOf(tokens / input)}
									{aside && <small>{aside}</small>}
								</dd>
							</div>
						))}
					</dl>
				</>
			)}
			{stop && <p>{stop}</p>}
			{marks.length > 0 && (
				<p className="f">
					{marks.length} cache {marks.length === 1 ? "marker" : "markers"}:{" "}
					{marks
						.map(
							(mark) =>
								`${mark.where} at ${mark.exact ? "" : "≈ "}${tokensOf(Math.round(mark.at * input))}`,
						)
						.join(", ")}
				</p>
			)}
			{notes.map((note) => (
				<p key={note}>{note}</p>
			))}
		</section>
	);
}
