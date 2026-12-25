// The Cache view over a range: one row per call, run by run, its prompt from one left edge to scale by tokens (read,
// written, not cached, the markers), so a shared prefix lines up down the rows and from run to run, and beside it the
// same call on its run's clock; a row that did not simply read says why, in words. Or by step: what each read, and what
// it wrote again that an earlier call had put in the cache, the dearest first.
import {
	type CacheCall,
	type Cause,
	causeWordsOf,
	type ExpiredCache,
	missingCostWordsOf,
	type RangeCache,
	type RangeCacheCall,
	type RangeCacheNode,
	type RangeCacheTotals,
	type RangeNothing,
	type RangeRun,
	stepPathOf,
} from "@graph-bench/contracts";
import { useMemo, useState } from "react";
import { type CallPlace, OpenedCallView, useListedCall } from "../calls";
import { countOf, dollarsOf, percentOf, tokensOf } from "../lib/amount-words";
import { ClockGrid, type ClockWindow, type StripItem } from "../lib/clock";
import { ColumnDollars, decimalsOf } from "../lib/column-dollars";
import { NameCell } from "../lib/name-cell";
import { NodeFilter, stepKeyOf } from "../lib/node-filter";
import { callOfAddress } from "../lib/run-address";
import { Fact, Key, matchesFilter, ToolRow } from "../lib/tool-page";
import {
	KeptFact,
	type ListedRun,
	ListOrder,
	NextFact,
	NodeList,
	orderIn,
	type RangeReading,
	RunRows,
	type RunsPlace,
	RunsTool,
	saysOf,
	useNodeList,
} from "../runs";
import {
	firstChunkOf,
	inputOf,
	mainPartOf,
	markersOf,
	PhaseBar,
	PromptBar,
	TokensBar,
	widestInputOf,
} from "./phase-bar";
import "./cache-tool.css";

type Order = "time" | "node";
const ORDERS: { order: Order; words: string; title: string }[] = [
	{
		order: "time",
		words: "in time",
		title: "every call, run by run, in the order sent",
	},
	{
		order: "node",
		words: "by node",
		title:
			"the steps of every run together, first the one that missed the most dollars",
	},
];

/** A call, with the reading of the run it is listed in. */
export interface CacheRow {
	/** Its address, `intake/r812/0003`. */
	key: string;
	row: { number: string; nestedRun?: string };
	run: Pick<RangeRun, "address" | "graphId">;
	cache: Pick<RangeCache, "doubleWrites" | "rulesBroken">;
	call: RangeCacheCall;
	/** The graph its step is of: the called run's, for a call of one. */
	graphId: string;
}
type Listed = ListedRun<CacheRow> | { run?: undefined; rows: CacheRow[] };

const keyOf = ({ key }: CacheRow) => key;
const stepOf = ({ call, graphId }: CacheRow) => ({ graphId, path: call.path });
const worthOf = ({ call }: CacheRow) => call.missedCost ?? 0;
const pathOf = ({ call }: CacheRow) =>
	stepPathOf({ path: call.path, node: "", nestedRun: call.nestedRun });
const timeOf = ({ call }: CacheRow): ClockWindow | undefined =>
	call.timing
		? { fromMs: call.timing.sentMs, toMs: endOf(call) ?? call.timing.sentMs }
		: undefined;
const endOf = ({ timing }: CacheCall) =>
	timing?.endedMs ?? timing?.firstTextMs ?? timing?.firstContentMs;

/** A run's list as made from its reading, kept while both are the same. */
const listedFrom = new WeakMap<RangeCache, ListedRun<CacheRow>>();

function listedOf(
	run: RangeRun,
	cache: RangeCache | undefined,
	nothing: RangeNothing | undefined,
): ListedRun<CacheRow> {
	const says = saysOf("cache", run, nothing);
	if (!cache) return { run, rows: [], spanMs: 1, ...(says && { says }) };
	const held = listedFrom.get(cache);
	if (held?.run === run) return held;
	const rows = cache.calls.map(
		(call): CacheRow => ({
			key: `${run.address}/${call.call}`,
			row: { number: call.call, nestedRun: call.nestedRun },
			run,
			cache,
			call,
			graphId:
				call.nestedRun?.slice(0, call.nestedRun.lastIndexOf("/")) ??
				run.graphId,
		}),
	);
	const listed = {
		run,
		rows,
		spanMs: Math.max(1, ...rows.map((each) => timeOf(each)?.toMs ?? 0)),
		...(says && { says }),
	};
	listedFrom.set(cache, listed);
	return listed;
}

export function CacheTool(props: {
	place: RunsPlace;
	range: RangeReading<"cache">;
	liveSeq: number;
	onOpen: (call: CallPlace | undefined) => void;
}) {
	const { place } = props;
	const { answer } = props.range;
	const [order, setOrder] = orderIn(place, ORDERS);
	const [node, setNode] = useState<string>();
	const isByNode = order === "node";
	const totals = answer?.totals;
	const runs = useMemo(
		() =>
			answer?.runs.map((run) =>
				listedOf(
					run,
					answer.rows[run.address]?.[0],
					answer.nothing[run.address],
				),
			),
		[answer],
	);
	const listed = useListedCall(place, runs, props.liveSeq, props.onOpen);
	const { rows, row: opened } = listed;
	const nodes = useNodeList<RangeCacheNode, CacheRow>({
		nodes: totals?.perNode ?? NO_NODE,
		rows,
		keyOf,
		stepOf,
		worthOf,
		opened,
	});
	const all: Listed[] | undefined =
		runs && (isByNode ? [{ rows: nodes.ordered }] : runs);
	const widest = useMemo(
		() => widestInputOf(rows.map(({ call }) => call)),
		[rows],
	);
	const decimals = decimalsOf(rows.map(({ call }) => call.cost.cost));
	const toggle = (key: string, openKey: string | undefined) =>
		listed.open(key === openKey ? undefined : key);
	return (
		<RunsTool<CacheRow, Listed>
			name="cache"
			noun="call"
			place={place}
			runs={all}
			problem={props.range.problem}
			totals={totals}
			readsAll={isByNode}
			facts={
				totals && (
					<CacheFacts
						totals={totals}
						node={totals.perNode.find((each) => stepKeyOf(each) === node)}
						rows={rows}
						place={place}
						opened={opened?.key}
						onOpen={listed.open}
					/>
				)
			}
			extra={
				<>
					<NodeFilter
						steps={totals?.perNode ?? []}
						node={node}
						onNode={setNode}
					/>
					<ListOrder orders={ORDERS} order={order} onOrder={setOrder} />
				</>
			}
			isNarrowed={node !== undefined}
			onWiden={() => setNode(undefined)}
			isShown={(each, filter) =>
				(node === undefined || stepKeyOf(stepOf(each)) === node) &&
				matchesFilter(
					filter,
					each.call.call,
					[each.graphId, ...each.call.path].join(" › "),
					each.call.nestedRun ?? "",
					outcomeTextOf(each.call),
					reasonOf(each) ?? "",
				)
			}
			keyOf={keyOf}
			isOpenable={(each, isNarrowed) =>
				!isByNode || nodes.isListed(each, isNarrowed)
			}
			opened={opened}
			onOpen={(each) => listed.open(each?.key)}
			pane={{
				label: "the call opened",
				title: (each) => (
					<>
						<span>{pathOf(each).join(" › ")}</span>
						<small>{each.call.call}</small>
					</>
				),
				body: (each) => (
					<>
						<CacheOfCall each={each} onGoTo={place.onGoTo} />
						<OpenedCallView opened={listed.detail} withoutCache />
					</>
				),
			}}
		>
			{(shown, openKey, none) =>
				isByNode ? (
					<NodeList
						list={nodes}
						shown={shown.flatMap(({ rows }) => rows)}
						isNarrowed={shown !== all}
						place={place}
						name="cache"
						className="cache-nodes"
						opened={openKey}
						none={none}
						head={<NodesHead nodes={totals?.perNode ?? NO_NODE} />}
						cells={(each) => (
							<>
								<TokensBar
									tokens={each}
									widest={widestNodeOf(totals?.perNode ?? NO_NODE)}
								/>
								<Figures of={each} share={each.share} cost={each.cost} />
							</>
						)}
						call={(each) => (
							<ToolRow
								key={each.key}
								className={each.key === openKey ? "dt-row open" : "dt-row"}
								address={`gbench://${each.key}:cache`}
								value={each.call}
								expanded={each.key === openKey}
								testId="cache-call"
								attributes={{
									"data-call": each.call.call,
									"data-open-key": each.key,
									"data-outcome": each.call.outcome,
								}}
								onOpen={() => toggle(each.key, openKey)}
							>
								<span />
								<NameCell path={[each.key]} />
								<span className="cache-why">
									{reasonOf(each) ?? outcomeTextOf(each.call)}
								</span>
								<Figures
									of={each.call}
									share={
										inputOf(each.call) > 0
											? (each.call.read ?? 0) / inputOf(each.call)
											: null
									}
									cost={each.call.cost.cost}
								/>
							</ToolRow>
						)}
						restWords={() => ""}
					/>
				) : (
					<CacheInTime
						place={place}
						shown={shown as ListedRun<CacheRow>[]}
						none={none}
						widest={widest}
						decimals={decimals}
						hasFailed={rows.some(({ call }) => call.outcome === "failed")}
						opened={openKey}
						standsAtRow={listed.standsAtRow}
						onToggle={(key) => toggle(key, openKey)}
					/>
				)
			}
		</RunsTool>
	);
}

const NO_NODE: RangeCacheNode[] = [];
const widestNodeOf = (nodes: RangeCacheNode[]) =>
	Math.max(1, ...nodes.map(inputOf));

const MISSED_TITLE =
	"tokens sent again that an earlier call had put in the cache: changed before them, or sent in parallel";

const NodesHead = (props: { nodes: RangeCacheNode[] }) => (
	<>
		<span>prompt tokens, 0 to {tokensOf(widestNodeOf(props.nodes))}</span>
		<span className="r">read</span>
		<span className="r" title={MISSED_TITLE}>
			missed
		</span>
		<span className="r" title="what reading the missed tokens would have saved">
			dollars missed
		</span>
		<span className="r cache-cost">cost</span>
	</>
);

/** Before a figure split by characters, not counted. */
const about = (isEstimate?: boolean) => (isEstimate ? "≈ " : "");
const aboutOf = (of: { missedIsEstimate?: true }) => about(of.missedIsEstimate);

/** What a step or a call read, missed and cost. */
const Figures = (props: {
	of: {
		missed?: number;
		missedIsEstimate?: true;
		missedCost?: number | null;
	};
	share: number | null;
	cost: number | null;
}) => (
	<>
		<span className="r">
			{props.share === null ? "—" : percentOf(props.share)}
		</span>
		<span className="r" title={MISSED_TITLE}>
			{props.of.missed ? aboutOf(props.of) + tokensOf(props.of.missed) : ""}
		</span>
		<span className="r">
			{props.of.missed
				? aboutOf(props.of) + dollarsOf(props.of.missedCost ?? null)
				: ""}
		</span>
		<span className="r f cache-cost">{dollarsOf(props.cost)}</span>
	</>
);

/** The share read, what the cache saved once its extra writes are paid, what was missed; of one step, its own. A fact at zero is not said. */
function CacheFacts(props: {
	totals: RangeCacheTotals;
	node?: RangeCacheNode;
	/** The calls read. */
	rows: CacheRow[];
	place: RunsPlace;
	opened?: string;
	onOpen: (key: string) => void;
}) {
	const { totals, node } = props;
	const { place, rows } = props;
	const keysOf = (is: (call: CacheCall) => boolean) =>
		rows
			.filter((each) => is(each.call))
			.filter((each) => !node || stepKeyOf(stepOf(each)) === stepKeyOf(node))
			.map(keyOf);
	const plain = keysOf(({ outcome }) => outcome === "plain");
	const next = { place, opened: props.opened, onOpen: props.onOpen };
	const saved = totals.saved ?? 0;
	const extra = totals.onWrites ?? 0;
	const steps = node ? [node] : totals.perNode;
	const mark = about(steps.some((each) => each.missedIsEstimate));
	const missed = steps.reduce(
		(sum, each) => ({
			tokens: sum.tokens + each.missed,
			cost: sum.cost + (each.missedCost ?? 0),
		}),
		{ tokens: 0, cost: 0 },
	);
	const share = node ? node.share : totals.share;
	return (
		<>
			<KeptFact
				totals={totals}
				value={share === null ? "—" : percentOf(share)}
				label={`of ${node ? "its " : ""}input read from the cache`}
				testId="cache-read"
			/>
			{!node && saved > extra && (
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
			)}
			{!node && saved <= extra && extra > 0 && (
				<Fact
					value={dollarsOf(extra - saved)}
					label="more than with no cache"
					title={`writing to the cache cost ${dollarsOf(extra)} more than plain input; reads saved ${dollarsOf(saved)}`}
					testId="cache-saved"
				/>
			)}
			{missed.tokens > 0 && (
				<NextFact
					{...next}
					all={allOf(place)}
					keys={keysOf((call) => !!call.missed)}
					words={`${mark}${tokensOf(missed.tokens)} tokens missed${missed.cost > 0 ? `, ${mark}${dollarsOf(missed.cost)}` : ""}`}
					title={MISSED_TITLE}
					testId="cache-tokens-missed"
				/>
			)}
			{!node && totals.expired && (
				<NextFact
					{...next}
					all={allOf(place)}
					keys={keysOf((call) => !!call.expired)}
					words={expiredWordsOf(totals.expired)}
					title="an earlier call had them in the cache within the hour before: a 1 h cache would have read them"
					testId="cache-expired"
				/>
			)}
			{!node && !place.earlier && plain.length > 0 && (
				<NextFact
					{...next}
					all={plain.length}
					keys={plain}
					words={`${countOf(plain.length, "call")} not cached`}
					title="neither read from the cache nor written to it"
					testId="cache-missed"
				/>
			)}
		</>
	);
}

/** What a 1 h cache would have come to for the tokens that expired: what it had saved, its dearer writes deducted. */
export const expiredWordsOf = ({ tokens, isEstimate, saved }: ExpiredCache) => {
	const worth =
		saved === null
			? "no price"
			: saved > 0
				? `a 1 h cache would have saved ${dollarsOf(saved)}`
				: "a 1 h cache would have cost more";
	return `${about(isEstimate)}${tokensOf(tokens)} tokens expired, ${worth}`;
};

/** How many there are is not said while some runs are not read: each is read before it goes around. */
const allOf = (place: RunsPlace) =>
	place.earlier ? Number.POSITIVE_INFINITY : 1;

/** The double write a call is in, of its run or across runs. */
const doubleOf = ({ cache, key }: CacheRow) =>
	cache.doubleWrites.find(({ addresses }) => addresses.includes(key));

/** The call it names is said by its number in the same run, by its address in another. */
const doubleWordsOf = (each: CacheRow): string | undefined => {
	const [first] = doubleOf(each)?.addresses ?? [];
	if (!first || first === each.key) return undefined;
	const own = `${each.run.address}/`;
	return `double write with ${first.startsWith(own) ? first.slice(own.length) : first}`;
};

/** What the double write this call is in cost, the group's own figures as the CLI says them: `≈ 3,522 tokens written twice, $0.00044`. */
export const doubleCostWordsOf = (each: CacheRow): string | undefined => {
	const group = doubleOf(each);
	if (!group) return undefined;
	return [
		`${group.approximate ? "≈ " : ""}${tokensOf(group.writtenTwice)} tokens written twice${group.calls.length > 2 ? ` by the group of ${group.calls.length}` : ""}`,
		group.cost === null ? undefined : dollarsOf(group.cost),
	]
		.filter((words) => words !== undefined)
		.join(", ");
};

const ruleWordsOf = ({ cache, call }: CacheRow): string[] =>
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
const reasonOf = (each: CacheRow): string | undefined => {
	const { call } = each;
	if (call.outcome === "failed") return call.error ?? "failed";
	if (call.outcome === "double write") return doubleWordsOf(each);
	return causeWordsOf(call) ?? undefined;
};

const SHORT_CHANGE: Record<string, string> = {
	tools: "other tools",
	tool_choice: "other tool choice",
	thinking: "other thinking",
	"output_config.format": "other output format",
	"output_config.effort": "other effort",
};
const SHORT_CAUSE: Record<Cause, string> = {
	"first write of this prefix": "first write",
	"an earlier block changed": "block changed",
	"the prefix expired": "expired",
	"a parallel call wrote the same prefix": "double write",
	"no marker": "no marker",
	"markers set below LangChain: not visible": "markers not visible",
	"below the model's minimum": "under minimum",
	unexplained: "unexplained",
};

/** The reason where a row has no room for the whole of it. */
export const shortReasonOf = ({ call }: CacheRow): string =>
	SHORT_CHANGE[call.changedBlock ?? ""] ??
	(call.cause ? SHORT_CAUSE[call.cause] : call.outcome);

/** A prompt the cache held only the smaller part of. */
const wroteMost = (call: CacheCall) => (call.written ?? 0) > (call.read ?? 0);

/**
 * A row's remarks: what the bench says of it; beside a read, the figures. A call that read most of its prompt is quiet
 * here, a conversation writing its last turn at every call: its pane says the same. The reason first: a narrow row
 * keeps it.
 */
export function remarksOf(each: CacheRow): string[] {
	const { call } = each;
	if (call.read && !wroteMost(call)) return [];
	return [reasonOf(each), partialWordsOf(call)].filter(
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

const stripItemsOf = ({ rows }: ListedRun<CacheRow>): StripItem[] =>
	rows.flatMap((each) => {
		const time = timeOf(each);
		if (!time) return [];
		return [
			{
				id: each.key,
				...time,
				parts: stripPartsOf(each.call),
				title: [
					each.call.call,
					pathOf(each).join(" › "),
					partialWordsOf(each.call) ?? outcomeTextOf(each.call),
					reasonOf(each),
				]
					.filter(Boolean)
					.join(" · "),
			},
		];
	});

/** One row per call, run by run, in the order sent. */
function CacheInTime(props: {
	place: RunsPlace;
	shown: ListedRun<CacheRow>[];
	none: React.ReactNode;
	widest: number;
	decimals: number;
	hasFailed: boolean;
	opened?: string;
	standsAtRow?: string;
	onToggle: (key: string) => void;
}) {
	return (
		<RunRows<CacheRow>
			runs={props.shown}
			place={props.place}
			keyOf={keyOf}
			timeOf={timeOf}
			opened={props.opened}
			standsAtRow={props.standsAtRow}
			className="cache-list"
			component="cache-chart"
			none={props.none}
			strip={{
				itemsOf: stripItemsOf,
				picked: props.opened,
				onPick: props.onToggle,
			}}
			legend={
				<Key
					parts={[
						["var(--read)", "read"],
						["var(--written)", "written"],
						["var(--plain)", "not cached"],
						["var(--answer)", "answering"],
						...(props.hasFailed
							? [["var(--err)", "failed"] as [string, string]]
							: []),
					]}
				>
					<span>
						<i className="line" />
						cache marker
					</span>
				</Key>
			}
			head={(clock) => (
				<>
					<span>call</span>
					<span>step</span>
					<span
						className="lane-calls"
						title="each prompt from the same left edge, to scale by tokens"
					>
						prompt tokens, 0 to {tokensOf(props.widest)}
					</span>
					<span className="lane-timeline">{clock}</span>
					<span className="r cache-in">tokens in</span>
					<span className="r">cost</span>
				</>
			)}
			row={(each, { lane }) => {
				const { call } = each;
				const isOpen = each.key === props.opened;
				const said = remarksOf(each);
				const [first] = said;
				// a failure is said as far as there is room
				const reason =
					call.outcome !== "failed" && first === reasonOf(each)
						? first
						: undefined;
				return (
					<ToolRow
						className={isOpen ? "dt-row open" : "dt-row"}
						address={`gbench://${each.key}:cache`}
						value={call}
						expanded={isOpen}
						testId="cache-call"
						attributes={{
							"data-call": call.call,
							"data-open-key": each.key,
							"data-outcome": call.outcome,
						}}
						onOpen={() => props.onToggle(each.key)}
					>
						<span className="calls-n">{call.call}</span>
						<NameCell
							path={pathOf(each)}
							title={[pathOf(each).join(" › "), ...said].join(" · ")}
							reason={
								reason
									? { long: reason, short: shortReasonOf(each) }
									: undefined
							}
						>
							{(reason ? said.slice(1) : said).map((words) => (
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
								notes={ruleWordsOf(each)}
							/>
						</span>
						<span className="lane-timeline clock-lane">
							<ClockGrid lane={lane} />
							<PhaseBar call={call} lane={lane} />
						</span>
						<span className="r cache-in">{tokensOf(call.input)}</span>
						<span className="r">
							<ColumnDollars
								dollars={call.cost.cost}
								decimals={props.decimals}
								missing={missingCostWordsOf(call.cost.why)}
							/>
						</span>
					</ToolRow>
				);
			}}
		/>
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
function CacheOfCall(props: { each: CacheRow; onGoTo: RunsPlace["onGoTo"] }) {
	const { call, key } = props.each;
	const mark = aboutOf(call);
	const from = call.missedFrom;
	const isElsewhere = from !== undefined && from !== key;
	const input = inputOf(call);
	const marks = markersOf(call);
	const stop = readStopOf(call);
	const why = reasonOf(props.each);
	const doubleCost = doubleCostWordsOf(props.each);
	const notes = ruleWordsOf(props.each);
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
			{!!call.missed && (
				<p>
					{mark}
					{tokensOf(call.missed)} tokens it sent had been put in the cache by an
					earlier call
					{call.missedCost
						? `: reading them would have saved ${mark}${dollarsOf(call.missedCost)}`
						: ""}
					.
				</p>
			)}
			{!!call.expired && (
				<p>
					{about(call.expiredIsEstimate)}
					{tokensOf(call.expired)} tokens it wrote had expired within the hour:
					a 1 h cache would have read them.
				</p>
			)}
			{isElsewhere && (
				<p>
					told against{" "}
					<button
						type="button"
						className="linked"
						title="open that call"
						data-testid="missed-from"
						onClick={() => props.onGoTo(callOfAddress(from))}
					>
						{from}
					</button>
				</p>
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
