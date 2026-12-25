// The Store view (store-capture §5): every store operation of the range, run by run in the order they ran; or, by item,
// everything the runs touched, as `namespace › key`, what they did to it against what it was before them, each opened with
// every operation on it across the runs.
import {
	itemAddressOf,
	type RangeNothing,
	type RangeRun,
	type RangeStore,
	type RangeStoreTotals,
	type StoreKind,
} from "@graph-bench/contracts";
import { useMemo, useState } from "react";
import type { CallPlace } from "../calls";
import { countOf } from "../lib/amount-words";
import { useKept } from "../lib/kept";
import { KindChips } from "../lib/kind-chips";
import { momentWordsOf, wholeMomentOf } from "../lib/local-time";
import { toggled } from "../lib/toggled";
import { Fact, matchesFilter } from "../lib/tool-page";
import {
	isNoneSeen,
	KeptFact,
	type ListedRun,
	ListOrder,
	orderIn,
	type RangeReading,
	type RunsPlace,
	RunsTool,
	saysOf,
	useOpenedOfRun,
} from "../runs";
import {
	type ItemLineRow,
	ItemList,
	isItemListed,
	type OpLineRow,
	OpList,
	type StoreLineRow,
} from "./store-lines";
import { AcrossRunsPane, OperationPane } from "./store-pane";
import {
	itemsOf,
	kindCountsOf,
	namespaceWords,
	nodeWordsOf,
	opRowsOf,
	opWordsOf,
	type RowWords,
	rowWordsOf,
	SEARCHED_OUTSIDE_WORDS,
	type StoreRow,
	seedWordsOf,
	sharedSegmentsOf,
	storeCountsOf,
	storeRowsOf,
	storeTextsOf,
} from "./store-rows";
import "./store-tool.css";

type Order = "order" | "item";
const ORDERS: { order: Order; words: string; title: string }[] = [
	{
		order: "order",
		words: "in order",
		title: "every operation, run by run, in the order they ran",
	},
	{
		order: "item",
		words: "by item",
		title:
			"one row per item over every run: what they wrote first, the reads folded by namespace",
	},
];

type ListedOps = ListedRun<StoreLineRow> & {
	view?: RangeStore;
	items: StoreRow[];
};
/** A run's operations; or, with no run, every item. */
type Listed = ListedOps | { run?: undefined; rows: ItemLineRow[] };

const opIdOf = (run: RangeRun, seq: number) => `${run.address}/op:${seq}`;
const rowOf = (each: StoreLineRow) => ("item" in each ? each.item : each.row);
const kindOf = (each: StoreLineRow) =>
	"item" in each ? each.item.kind : each.kind;
const keyOf = (each: StoreLineRow) => each.id;
/** The step that made it, after its graph, as the Graph view's link names a step. */
const stepTextOf = ({ op, run }: Extract<StoreLineRow, { op: unknown }>) =>
	op.nestedRun ? nodeWordsOf(op) : `${run.graphId} › ${op.node}`;

/** A run's list as made from its store, kept while both are the same. */
const listedFrom = new WeakMap<RangeStore, ListedOps>();

function listedOf(
	run: RangeRun,
	view: RangeStore | undefined,
	nothing: RangeNothing | undefined,
	isAlone: boolean,
): ListedOps {
	const says = saysOf("store", run, nothing);
	if (!view)
		return { run, rows: [], items: [], spanMs: 1, ...(says && { says }) };
	const held = listedFrom.get(view);
	if (held?.run === run && (held.says === undefined) === isAlone) return held;
	const items = storeRowsOf(view);
	const madeAt = view.ops.flatMap(({ atMs }) => atMs ?? []);
	const listed: ListedOps = {
		run,
		view,
		items,
		rows: opRowsOf(view, items).map((each) => ({
			...each,
			id: opIdOf(run, each.op.seq),
			run,
		})),
		spanMs: madeAt.reduce((last, at) => Math.max(last, at), 1),
		// one run's is said with the facts
		...(!isAlone && {
			says: {
				words: view.seededFrom
					? `seeded from ${view.seededFrom}`
					: `seed ${seedWordsOf(view)}`,
				title: seedDetailOf(view),
			},
		}),
	};
	listedFrom.set(view, listed);
	return listed;
}

/** What its store held when it began, by namespace. */
const seedDetailOf = (view: RangeStore) =>
	[
		view.seedTakenAt && `taken ${wholeMomentOf(view.seedTakenAt)}`,
		...view.seedNamespaces.map(
			({ namespace, size }) =>
				`${namespaceWords(namespace)}: ${countOf(size, "item")}`,
		),
	]
		.filter(Boolean)
		.join("\n");

export function StoreTool(props: {
	place: RunsPlace;
	range: RangeReading<"store">;
	liveSeq: number;
	onOpenCall: (call: CallPlace) => void;
}) {
	const { place, liveSeq } = props;
	const { answer } = props.range;
	const [order, setOrder] = orderIn(place, ORDERS);
	const [openedItem, setOpenedItem] = useKept<string | undefined>(
		"store:item",
		() => undefined,
	);
	const [openedOp, setOpenedOp] = useOpenedOfRun("store", place);
	const [kinds, setKinds] = useState<ReadonlySet<StoreKind>>(new Set());
	/** How many reads each namespace shows; none, folded. */
	const [readsShown, setReadsShown] = useState<Record<string, number>>({});
	const isByItem = order === "item";
	const totals = answer?.totals;
	const runs = useMemo(
		() =>
			answer?.runs.map((run) =>
				listedOf(
					run,
					answer.rows[run.address]?.[0],
					answer.nothing[run.address],
					answer.runs.length === 1,
				),
			),
		[answer],
	);
	const views = useMemo(
		() => runs?.flatMap(({ view }) => view ?? []) ?? [],
		[runs],
	);
	const items = useMemo(
		() =>
			isByItem && runs
				? itemsOf(
						runs.flatMap(({ run, items }) =>
							items.map((row) => ({ run, row })),
						),
					).map((item): ItemLineRow => ({ id: item.open, item }))
				: [],
		[isByItem, runs],
	);
	const listed: Listed[] | undefined = useMemo(
		() => runs && (isByItem ? [{ rows: items }] : runs),
		[runs, isByItem, items],
	);
	const rows = useMemo(
		() => (listed ?? []).flatMap((each): StoreLineRow[] => each.rows),
		[listed],
	);
	const shared = useMemo(
		() => sharedSegmentsOf(rows.map((each) => rowOf(each).namespace)),
		[rows],
	);
	const openedId = isByItem ? openedItem : openedOp;
	const opened = openedId ? rows.find(({ id }) => id === openedId) : undefined;
	const open = (each: StoreLineRow | undefined) => {
		if (each && "run" in each) return setOpenedOp(each.run, each.id);
		if (!isByItem)
			return opened && "run" in opened && setOpenedOp(opened.run, undefined);
		setOpenedItem(each?.id);
		// a run opened gives its pane up
		if (each && place.at?.pane === "run") place.onOpenRun(undefined);
	};
	const toggle = (each: StoreLineRow, openKey: string | undefined) =>
		open(each.id === openKey ? undefined : each);
	return (
		<RunsTool<StoreLineRow, Listed>
			name="store"
			noun={isByItem ? "item" : "operation"}
			place={place}
			runs={listed}
			problem={props.range.problem}
			totals={isByItem ? undefined : totals}
			readsAll={isByItem}
			facts={
				totals && (
					<StoreFacts
						totals={totals}
						only={totals.runs === 1 ? views[0] : undefined}
					/>
				)
			}
			extra={
				<>
					<KindChips
						lead={isByItem ? "items" : "operations"}
						kinds={kindCountsOf(
							isByItem
								? Object.fromEntries(
										[...Map.groupBy(rows, kindOf)].map(([kind, of]) => [
											kind,
											of.length,
										]),
									)
								: (totals?.kinds ?? {}),
						)}
						pressed={kinds}
						onToggle={(kind) =>
							setKinds((held) => toggled(held, kind as StoreKind))
						}
					/>
					<ListOrder orders={ORDERS} order={order} onOrder={setOrder} />
				</>
			}
			isNarrowed={kinds.size > 0}
			onWiden={() => setKinds(new Set())}
			isShown={(each, filter) =>
				(kinds.size === 0 || kinds.has(kindOf(each))) &&
				matchesFilter(
					filter,
					...("op" in each
						? [
								...storeTextsOf(each.row, [stepTextOf(each)]),
								each.op.op,
								each.op.nestedRun ?? "",
								wordsText(opWordsOf(each)),
							]
						: storeTextsOf(each.item)),
				)
			}
			keyOf={keyOf}
			isOpenable={(each) =>
				!("item" in each) || isItemListed(each.item, readsShown)
			}
			opened={opened}
			onOpen={open}
			pane={{
				label: "the item opened",
				title: (each) => <PaneTitle row={rowOf(each)} />,
				body: (each) =>
					"item" in each ? (
						<AcrossRunsPane
							key={each.id}
							item={each.item}
							liveSeq={liveSeq}
							onOpenOp={(run, { seq }) => {
								setOrder("order");
								setOpenedOp(run, opIdOf(run, seq));
							}}
						/>
					) : (
						<OperationPane
							key={each.id}
							each={each}
							liveSeq={liveSeq}
							pickedCall={place.at?.call}
							onOpenCall={props.onOpenCall}
						/>
					),
			}}
		>
			{(shown, openKey, none) =>
				isByItem ? (
					<ItemList
						items={shown.flatMap(({ rows }) =>
							(rows as ItemLineRow[]).map(({ item }) => item),
						)}
						none={none}
						reading={
							place.earlier && (
								<div className="run-earlier">
									reading {countOf(place.earlier.runs, "earlier run")}…
								</div>
							)
						}
						shared={shared}
						readsShown={readsShown}
						onReads={(namespace, count) =>
							setReadsShown(({ [namespace]: _, ...rest }) =>
								count ? { ...rest, [namespace]: count } : rest,
							)
						}
						opened={openKey}
						onOpen={(item) => toggle({ id: item.open, item }, openKey)}
					/>
				) : (
					<OpList
						place={place}
						shown={shown as ListedRun<OpLineRow>[]}
						none={none}
						shared={shared}
						opened={openKey}
						onOpen={(each) => toggle(each, openKey)}
					/>
				)
			}
		</RunsTool>
	);
}

const wordsText = (words: RowWords) =>
	[words.mark, words.text, words.rest].filter(Boolean).join(" ");

function StoreFacts(props: { totals: RangeStoreTotals; only?: RangeStore }) {
	const { totals, only } = props;
	const counts = storeCountsOf(totals);
	return (
		<>
			<KeptFact
				totals={totals}
				value={counts.changed}
				label={`${counts.changed === 1 ? "change" : "changes"}${counts.changeKinds ? `: ${counts.changeKinds}` : ""}`}
				testId="store-written"
			/>
			{!isNoneSeen(totals) && (
				<Fact
					value={counts.operations.toLocaleString("en-US")}
					label={`${counts.operations === 1 ? "operation" : "operations"}${counts.opKinds ? `: ${counts.opKinds}` : ""}`}
					testId="store-operations"
				/>
			)}
			{totals.misses > 0 && (
				<Fact
					tone="warn"
					value={totals.misses}
					label={totals.misses === 1 ? "miss" : "misses"}
					title="read outside the seed: on replay, nothing is there to find"
				/>
			)}
			{totals.searchedOutside > 0 && (
				<Fact
					value={totals.searchedOutside}
					label="searched outside the seed"
					title={SEARCHED_OUTSIDE_WORDS}
					testId="store-searched-outside"
				/>
			)}
			{only && <SeedFacts view={only} />}
		</>
	);
}

/** What the one run's store held when it began. */
function SeedFacts(props: { view: RangeStore }) {
	const { view } = props;
	const seed = seedDetailOf(view);
	return (
		<>
			<span className="fact" title={seed} data-testid="store-seed">
				seed <b>{seedWordsOf(view)}</b>
			</span>
			{view.seededFrom && (
				<span className="fact" title={seed}>
					seeded from <b>{view.seededFrom}</b>
				</span>
			)}
			{view.seedTakenAt && (
				<span className="fact" title={seed}>
					seed taken <b>{momentWordsOf(view.seedTakenAt)}</b>
				</span>
			)}
		</>
	);
}

function PaneTitle(props: { row: StoreRow }) {
	const { row } = props;
	const words = rowWordsOf(row);
	return (
		<>
			<span title={itemAddressOf(row.namespace, row.key ?? "")}>
				<i className="store-ns">
					{row.search ? "search " : ""}
					{namespaceWords(row.namespace)}
					{row.key !== undefined && " › "}
				</i>
				{row.key ?? (row.search?.query ? `"${row.search.query}"` : "")}
			</span>
			<small>{wordsText(words)}</small>
		</>
	);
}
