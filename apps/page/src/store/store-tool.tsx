// The Store page (store-capture §5): every item the run touched in its store, as `namespace › key`, what the run did to it
// against the seed, at which steps and by which node; what it wrote first, the reads folded after, by namespace (D1-1). Or every operation in the
// order it ran. A row pressed opens its item beside or under the list: what the run changed, its value at the end, and
// every operation on it, each with the model calls of its node at its step.
import {
	type CallRow,
	itemAddressOf,
	type RunDetail,
	type StoreKind,
	type StoreOp,
	type StoreView,
} from "@graph-bench/contracts";
import { type ReactNode, useMemo, useState } from "react";
import { callsOfStep, linkCalls } from "../calls";
import { countOf } from "../lib/amount-words";
import { useKept } from "../lib/kept";
import { KindChips } from "../lib/kind-chips";
import { momentWordsOf, wholeMomentOf } from "../lib/local-time";
import { useNameColumn } from "../lib/name-cell";
import type { JsonReading } from "../lib/read-json";
import {
	Fact,
	matchesFilter,
	ToolPage,
	ToolRow,
	useToolList,
} from "../lib/tool-page";
import { AddressCell, MarkedWords } from "./address-cell";
import { StorePane } from "./store-pane";
import {
	type ByItem,
	byItemOf,
	kindCountsOf,
	namespaceWords,
	type OpRow,
	opLeadOf,
	opRowsOf,
	opWordsOf,
	type RowWords,
	rowWordsOf,
	SEARCHED_OUTSIDE_WORDS,
	type StepMark,
	type StoreRow,
	seedWordsOf,
	sharedSegmentsOf,
	storeCountsOf,
	storeRowsOf,
	storeStepsOf,
	storeTextsOf,
} from "./store-rows";
import "./store-tool.css";
import { Loading } from "../lib/loading";

/** The reads of a namespace shown at a time, once their fold is opened. */
const READS_AT_ONCE = 50;

type Order = "item" | "order";

/** What the Store page has open, kept while another page is shown: the order, an item, the operation it was opened at. */
interface StoreOpened {
	order: Order;
	item?: string;
	seq?: number;
}

/** A line of the list: an item, or one operation on it. */
interface Listed {
	open: string;
	row: StoreRow;
	kind: StoreKind;
	op?: StoreOp;
}

interface StoreToolProps {
	run: RunDetail;
	/** The run's rows: an operation leads to the model calls its node made at its step. */
	calls: CallRow[];
	reading: JsonReading<StoreView> | undefined;
	onOpenCall: (number: string) => void;
	pickedCall?: string;
}

export function StoreTool(props: StoreToolProps) {
	const { reading } = props;
	if (!reading)
		return <Loading testId="store-reading" what="reading the store…" />;
	// an instance with no store read for runs: as a run with none
	if ("problem" in reading && !reading.problem.startsWith("404"))
		return (
			<div className="empty" data-testid="store-read-failed">
				the store could not be read ({reading.problem})
			</div>
		);
	// V4-1: a run no hook could capture says why, in the instance's own words, never the empty view
	if ("value" in reading && reading.value.uncaptured)
		return (
			<div className="empty" data-testid="store-uncaptured">
				No store calls kept: {reading.value.uncaptured}.
			</div>
		);
	if ("problem" in reading || reading.value.ops.length === 0)
		return (
			<div className="empty" data-testid="store-none">
				No store call in this run.
			</div>
		);
	return <StoreOfRun {...props} view={reading.value} />;
}

function StoreOfRun(props: StoreToolProps & { view: StoreView }) {
	const { view, run } = props;
	const rows = useMemo(() => storeRowsOf(view), [view]);
	const ops = useMemo(() => opRowsOf(view, rows), [view, rows]);
	const steps = useMemo(() => storeStepsOf(view, run.tasks), [view, run.tasks]);
	const shared = useMemo(
		() => sharedSegmentsOf(rows.map((row) => row.namespace)),
		[rows],
	);
	const linked = useMemo(() => linkCalls(run, props.calls), [run, props.calls]);
	const [opened, setOpened] = useKept<StoreOpened>(
		`store:${run.graphId}/${run.name}`,
		() => ({ order: "item" }),
	);
	const [kinds, setKinds] = useState<ReadonlySet<StoreKind>>(new Set());
	/** How many reads each namespace shows; none, folded. */
	const [readsShown, setReadsShown] = useState<Record<string, number>>({});
	const counts = storeCountsOf(view);
	const byItem = opened.order === "item";
	const listed: Listed[] = byItem
		? rows.map((row) => ({ open: row.open, row, kind: row.kind }))
		: ops;
	const kindOf = (each: Listed) => each.kind;
	const isKept = (each: Listed, filter: string) =>
		(kinds.size === 0 || kinds.has(each.kind)) &&
		matchesFilter(
			filter,
			...storeTextsOf(each.row),
			...(each.op ? [each.op.op, wordsText(opWordsOf(each as OpRow))] : []),
		);
	const byItemFor = (filter: string) =>
		byItemOf(
			rows.filter((row) =>
				isKept({ open: row.open, row, kind: row.kind }, filter),
			),
		);
	const readsListedOf = ({ folds }: ByItem) =>
		folds.flatMap((fold) =>
			fold.reads.slice(0, readsShown[namespaceWords(fold.namespace)] ?? 0),
		);
	const openedListed: Listed | undefined = byItem
		? listed.find((each) => each.open === opened.item)
		: (ops.find((each) => each.op.seq === opened.seq) ??
			ops.find((each) => each.row.open === opened.item));
	const callsOf = (op: StoreOp) => callsOfStep(run, linked, op.step, op.node);
	return (
		<ToolPage
			name="store"
			placeholder="Filter items"
			filterFirst
			facts={<StoreFacts view={view} counts={counts} />}
			extra={
				<>
					<KindChips
						lead={byItem ? "items" : "operations"}
						kinds={kindCountsOf(listed.map(kindOf))}
						pressed={kinds}
						onToggle={(kind) =>
							setKinds((held) => {
								const next = new Set(held);
								if (!next.delete(kind as StoreKind))
									next.add(kind as StoreKind);
								return next;
							})
						}
					/>
					{/* biome-ignore lint/a11y/useSemanticElements: two buttons, one pressed: the list's order */}
					<span
						className="store-order"
						role="group"
						aria-label="the list's order"
						data-testid="store-order"
					>
						{(
							[
								["item", "by item"],
								["order", "in order"],
							] as const
						).map(([order, words]) => (
							<button
								type="button"
								key={order}
								aria-pressed={opened.order === order}
								title={
									order === "item"
										? "one row per item: what the run wrote first, the reads folded by namespace"
										: "one row per operation, in the order they ran"
								}
								onClick={() => setOpened({ ...opened, order })}
							>
								{words}
							</button>
						))}
					</span>
				</>
			}
			items={(filter) =>
				byItem
					? (() => {
							const byItem = byItemFor(filter);
							return [...byItem.first, ...readsListedOf(byItem)].map(
								(row): Listed => ({ open: row.open, row, kind: row.kind }),
							);
						})()
					: ops.filter((each) => isKept(each, filter))
			}
			keyOf={(each) => each.open}
			opened={openedListed}
			onOpen={(next) =>
				setOpened({
					order: opened.order,
					...(next ? { item: next.row.open } : {}),
					...(next?.op ? { seq: next.op.seq } : {}),
				})
			}
			pane={{
				label: "the item opened",
				title: (each) => <PaneTitle row={each.row} />,
				body: (each) => (
					<StorePane
						row={each.row}
						at={each.op?.seq}
						callsOf={callsOf}
						onOpenCall={props.onOpenCall}
						pickedCall={props.pickedCall}
					/>
				),
			}}
		>
			{(shown, filter) =>
				byItem ? (
					<ItemList
						byItem={byItemFor(filter)}
						steps={steps}
						shared={shared}
						readsShown={readsShown}
						onReads={(namespace, count) =>
							setReadsShown({ ...readsShown, [namespace]: count })
						}
						openedKey={openedListed?.open}
						onOpen={(row) =>
							setOpened({
								order: "item",
								...(row.open === opened.item ? {} : { item: row.open }),
							})
						}
					/>
				) : (
					<OpList
						shown={shown as OpRow[]}
						steps={steps}
						shared={shared}
						openedKey={openedListed?.open}
						onOpen={(each) =>
							setOpened(
								each.op.seq === opened.seq
									? { order: "order" }
									: { order: "order", item: each.row.open, seq: each.op.seq },
							)
						}
					/>
				)
			}
		</ToolPage>
	);
}

const wordsText = (words: RowWords) =>
	[words.mark, words.text, words.rest].filter(Boolean).join(" ");

function StoreFacts(props: {
	view: StoreView;
	counts: ReturnType<typeof storeCountsOf>;
}) {
	const { view, counts } = props;
	const seed = view.seedNamespaces
		.map(
			({ namespace, size }) =>
				`${namespaceWords(namespace)}: ${countOf(size, "item")}`,
		)
		.join("\n");
	return (
		<>
			<Fact
				lead
				value={counts.changed}
				label={`${counts.changed === 1 ? "change" : "changes"}${counts.changeKinds ? `: ${counts.changeKinds}` : ""}`}
				testId="store-written"
			/>
			<Fact
				value={counts.operations}
				label={`${counts.operations === 1 ? "operation" : "operations"}${counts.opKinds ? `: ${counts.opKinds}` : ""}`}
				testId="store-operations"
			/>
			{counts.misses > 0 && (
				<Fact
					tone="warn"
					value={counts.misses}
					label={counts.misses === 1 ? "miss" : "misses"}
					title="read outside the seed: on replay, nothing is there to find"
				/>
			)}
			{counts.searchedOutside > 0 && (
				<Fact
					value={counts.searchedOutside}
					label="searched outside the seed"
					title={SEARCHED_OUTSIDE_WORDS}
					testId="store-searched-outside"
				/>
			)}
			<span className="fact" title={seed} data-testid="store-seed">
				seed <b>{seedWordsOf(view)}</b>
			</span>
			{view.seededFrom && (
				<span className="fact" title={seed}>
					seeded from <b>{view.seededFrom}</b>
				</span>
			)}
			{view.seedTakenAt && (
				<span
					className="fact"
					title={`${wholeMomentOf(view.seedTakenAt)}\n${seed}`}
				>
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

/** The head over the steps: their numbers, one in every few when there are many. */
function StepsHead(props: { steps: number[] }) {
	const every = Math.ceil(props.steps.length / 14);
	return (
		<span className="store-steps" aria-hidden="true">
			{props.steps.map((step, index) => (
				<i key={step} title={`step ${step}`}>
					<b>{index % every === 0 ? step : ""}</b>
				</i>
			))}
		</span>
	);
}

const MARK_WORDS: Record<StepMark, string> = {
	write: "written",
	miss: "read outside the seed",
	read: "read",
};

/** A row's steps: a thin line, a mark only where something happened. */
function StepStrip(props: {
	steps: number[];
	marks: ReadonlyMap<number, StepMark>;
}) {
	return (
		<span className="store-steps">
			{props.steps.map((step) => {
				const mark = props.marks.get(step);
				return (
					<i
						key={step}
						className={mark && `m-${mark}`}
						title={mark ? `step ${step}: ${MARK_WORDS[mark]}` : undefined}
					/>
				);
			})}
		</span>
	);
}

/** The nodes that wrote it; a row only read, those that read it, quieter; an operation, its node. */
function ByCell(props: { row: StoreRow; op?: StoreOp }) {
	const { op } = props;
	const isWrite = (each: StoreOp) => each.op === "put" || each.op === "delete";
	const writers = op ? (isWrite(op) ? [op.node] : []) : props.row.writers;
	const nodes = writers.length ? writers : op ? [op.node] : props.row.readers;
	return (
		<span
			className={writers.length ? "col-by" : "col-by still"}
			title={`${writers.length ? "written" : "read"} by ${nodes.join(", ")}`}
		>
			{nodes.join(", ")}
		</span>
	);
}

function ListHead(props: { name: string; what: string; steps: number[] }) {
	return (
		<div className="dt-head">
			<span>{props.name}</span>
			<span>{props.what}</span>
			<StepsHead steps={props.steps} />
			<span className="col-by">step</span>
		</div>
	);
}

function ItemList(props: {
	byItem: ByItem;
	steps: number[];
	shared: ReadonlySet<number>;
	readsShown: Record<string, number>;
	onReads: (namespace: string, count: number) => void;
	openedKey?: string;
	onOpen: (row: StoreRow) => void;
}) {
	const { byItem, steps } = props;
	const rowCount =
		byItem.first.length +
		byItem.folds.reduce(
			(sum, fold) =>
				sum + 1 + (props.readsShown[namespaceWords(fold.namespace)] ?? 0),
			0,
		);
	const { ref, width } = useToolList({ rowCount, opened: props.openedKey });
	const names = useMemo(
		() =>
			[...byItem.first, ...byItem.folds.flatMap((fold) => fold.reads)].map(
				(row) => [
					...row.namespace,
					row.key ?? `search ${row.search?.query ?? ""}`,
				],
			),
		[byItem],
	);
	const column = useNameColumn(names, [], width, [], true);
	const line = (row: StoreRow) => (
		<ItemLine
			key={row.open}
			row={row}
			steps={steps}
			shared={props.shared}
			open={row.open === props.openedKey}
			onOpen={() => props.onOpen(row)}
		/>
	);
	return (
		<div
			className="dt-pane list store-list"
			ref={ref}
			style={column.style}
			data-testid="store-items"
			data-component="store-items"
		>
			<ListHead name="item" what="what the run did" steps={steps} />
			<div className="dt-list">
				{byItem.first.map(line)}
				{byItem.folds.map((fold) => {
					const named = namespaceWords(fold.namespace);
					const shown = props.readsShown[named] ?? 0;
					return (
						<div key={named} data-testid="store-read-fold">
							<button
								type="button"
								className="store-reads"
								aria-expanded={shown > 0}
								data-testid="store-reads"
								onClick={() =>
									props.onReads(named, shown > 0 ? 0 : READS_AT_ONCE)
								}
							>
								<span aria-hidden="true">{shown > 0 ? "▾" : "▸"}</span>
								{fold.reads.length} read in {named}
							</button>
							{fold.reads.slice(0, shown).map(line)}
							{shown > 0 && fold.reads.length > shown && (
								<button
									type="button"
									className="store-reads more"
									data-testid="store-reads-more"
									onClick={() => props.onReads(named, shown + READS_AT_ONCE)}
								>
									{Math.min(READS_AT_ONCE, fold.reads.length - shown)} more of{" "}
									{fold.reads.length - shown}
								</button>
							)}
						</div>
					);
				})}
			</div>
			{byItem.first.length + byItem.folds.length === 0 && (
				<div className="dt-none">No item matches.</div>
			)}
		</div>
	);
}

function ItemLine(props: {
	row: StoreRow;
	steps: number[];
	shared: ReadonlySet<number>;
	open: boolean;
	onOpen: () => void;
}) {
	const { row } = props;
	const words = rowWordsOf(row);
	return (
		<StoreLine
			row={row}
			open={props.open}
			kind={row.kind}
			onOpen={props.onOpen}
			name={
				<AddressCell
					segments={row.namespace}
					shared={props.shared}
					lead={row.search ? "search" : undefined}
					name={row.key ?? (row.search?.query ? `"${row.search.query}"` : "")}
				/>
			}
			words={words}
			outside={row.outside.size > 0}
			steps={props.steps}
			marks={row.marks}
		/>
	);
}

function OpList(props: {
	shown: OpRow[];
	steps: number[];
	shared: ReadonlySet<number>;
	openedKey?: string;
	onOpen: (each: OpRow) => void;
}) {
	const { shown, steps } = props;
	const { ref, width } = useToolList({
		rowCount: shown.length,
		opened: props.openedKey,
	});
	const names = useMemo(
		() =>
			shown.map(({ op, row }) => [
				op.op,
				...row.namespace,
				row.key ?? row.search?.query ?? "",
			]),
		[shown],
	);
	const column = useNameColumn(names, [], width, [], true);
	return (
		<div
			className="dt-pane list store-list"
			ref={ref}
			style={column.style}
			data-testid="store-ops"
			data-component="store-ops"
		>
			<ListHead name="operation" what="what it found" steps={steps} />
			<div className="dt-list">
				{shown.map((each) => (
					<StoreLine
						key={each.open}
						row={each.row}
						open={each.open === props.openedKey}
						openKey={each.open}
						kind={each.kind}
						onOpen={() => props.onOpen(each)}
						title={`#${each.op.seq} at step ${each.op.step}`}
						name={
							<AddressCell
								lead={opLeadOf(each.op)}
								segments={each.row.namespace}
								shared={props.shared}
								name={
									each.row.key ?? (each.op.query ? `"${each.op.query}"` : "")
								}
							/>
						}
						words={opWordsOf(each)}
						miss={each.op.miss}
						outside={each.row.outside.has(each.op.seq)}
						op={each.op}
						steps={steps}
						marks={
							new Map([
								[
									each.op.step,
									each.kind === "read"
										? "read"
										: each.kind === "missed"
											? "miss"
											: "write",
								],
							])
						}
					/>
				))}
			</div>
			{shown.length === 0 && (
				<div className="dt-none">No operation matches.</div>
			)}
		</div>
	);
}

function StoreLine(props: {
	row: StoreRow;
	open: boolean;
	openKey?: string;
	kind: StoreKind;
	onOpen: () => void;
	title?: string;
	name: ReactNode;
	words: RowWords;
	miss?: boolean;
	/** A search outside the seed that found items (T112). */
	outside?: boolean;
	/** One operation's line: its node, not the item's. */
	op?: StoreOp;
	steps: number[];
	marks: ReadonlyMap<number, StepMark>;
}) {
	const { row } = props;
	const address =
		row.key === undefined ? undefined : itemAddressOf(row.namespace, row.key);
	return (
		<ToolRow
			className={props.open ? "dt-row open" : "dt-row"}
			address={address}
			value={row.has ? row.after : undefined}
			expanded={props.open}
			title={props.title}
			testId="store-row"
			component="store-row"
			attributes={{
				"data-open-key": props.openKey ?? row.open,
				"data-kind": props.kind,
			}}
			onOpen={props.onOpen}
		>
			{props.name}
			<MarkedWords
				words={props.words}
				miss={props.miss ?? props.kind === "missed"}
				outside={props.outside}
			/>
			<StepStrip steps={props.steps} marks={props.marks} />
			<ByCell row={row} {...(props.op ? { op: props.op } : {})} />
		</ToolRow>
	);
}
