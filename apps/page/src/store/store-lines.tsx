// The lines of the Store view's two lists: an operation of a run, in order; an item over every run that touched it, what
// they wrote first, the reads folded after, by namespace (D1-1).
import {
	itemAddressOf,
	type RangeRun,
	type StoreKind,
} from "@graph-bench/contracts";
import { type ReactNode, useMemo } from "react";
import { useWidth } from "../lib/clock";
import { localTimeOf, wholeMomentOf } from "../lib/local-time";
import { useNameColumn } from "../lib/name-cell";
import { ToolRow, useToolList } from "../lib/tool-page";
import { copiesWhole, type ListedRun, RunRows, type RunsPlace } from "../runs";
import { AddressCell, MarkedWords } from "./address-cell";
import {
	byItemOf,
	type ItemRow,
	isFirst,
	namespaceWords,
	nodeWordsOf,
	type OpRow,
	opLeadOf,
	opWordsOf,
	type RowWords,
	rowWordsOf,
	type StepMark,
	type StoreRow,
	type StoreRowOp,
} from "./store-rows";
import { wholeValueOf } from "./use-run-store";

export type RunPlace = Pick<RangeRun, "graphId" | "name">;

/** An operation, or an item: `id` its own among every run's. */
export type StoreLineRow =
	| ({ id: string; run: RangeRun } & OpRow)
	| { id: string; item: ItemRow };
export type OpLineRow = Extract<StoreLineRow, { op: unknown }>;
export type ItemLineRow = Extract<StoreLineRow, { item: unknown }>;

/** The reads of a namespace shown at a time, once their fold is opened. */
export const READS_AT_ONCE = 50;

const nameOf = (row: StoreRow) => [
	...row.namespace,
	row.key ?? `search ${row.search?.query ?? ""}`,
];

export function OpList(props: {
	place: RunsPlace;
	shown: ListedRun<StoreLineRow>[];
	none: ReactNode;
	steps: number[];
	shared: ReadonlySet<number>;
	opened?: string;
	onOpen: (row: OpLineRow) => void;
}) {
	const { shown, steps } = props;
	const scroller = useWidth<HTMLDivElement>();
	const names = useMemo(
		() =>
			shown.flatMap(({ rows }) =>
				(rows as OpLineRow[]).map(({ op, row }) => [op.op, ...nameOf(row)]),
			),
		[shown],
	);
	const column = useNameColumn(names, [], scroller.width, [], true);
	return (
		<RunRows
			runs={shown}
			place={props.place}
			scroller={scroller}
			keyOf={({ id }) => id}
			wholeOf={(each) =>
				wholeValueOf((each as OpLineRow).run, (each as OpLineRow).row.open)
			}
			opened={props.opened}
			className="store-list"
			style={column.style}
			component="store-ops"
			none={props.none}
			head={() => (
				<>
					<span>operation</span>
					<span>what it found</span>
					<StepsHead steps={steps} />
					<span className="col-by">step</span>
				</>
			)}
			row={(line) => {
				const each = line as OpLineRow;
				return (
					<StoreLine
						row={each.row}
						open={each.id === props.opened}
						openKey={each.id}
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
					>
						<StepStrip
							steps={steps}
							marks={new Map([[each.op.step, markOf(each.kind)]])}
						/>
					</StoreLine>
				);
			}}
		/>
	);
}

const markOf = (kind: StoreKind): StepMark =>
	kind === "read" ? "read" : kind === "missed" ? "miss" : "write";

export function ItemList(props: {
	items: ItemRow[];
	none: ReactNode;
	/** Runs of the range still being read. */
	reading?: ReactNode;
	shared: ReadonlySet<number>;
	/** How many reads each namespace shows; none, folded. */
	readsShown: Record<string, number>;
	onReads: (namespace: string, count: number) => void;
	opened?: string;
	onOpen: (row: ItemRow) => void;
}) {
	const { items, opened } = props;
	const { first, folds } = useMemo(() => byItemOf(items), [items]);
	const { ref, width } = useToolList({ rowCount: items.length, opened });
	const names = useMemo(() => items.map(nameOf), [items]);
	const column = useNameColumn(names, [], width, [], true);
	const line = (item: ItemRow) => {
		const last = item.runs.at(-1)?.run as RangeRun;
		return (
			// biome-ignore lint/a11y/noStaticElementInteractions: the row in it is what the keys are on
			<div
				key={item.open}
				className="store-item-row"
				onKeyDown={copiesWhole(() => wholeValueOf(last, item.open))}
			>
				<StoreLine
					row={item}
					open={item.open === opened}
					openKey={item.open}
					kind={item.kind}
					onOpen={() => props.onOpen(item)}
					name={
						<AddressCell
							segments={item.namespace}
							shared={props.shared}
							lead={item.search ? "search" : undefined}
							name={
								item.key ?? (item.search?.query ? `"${item.search.query}"` : "")
							}
						/>
					}
					words={rowWordsOf(item)}
					outside={item.outside.size > 0}
				>
					<span
						className="col-runs"
						title={item.runs
							.map(
								({ run }) => `${run.address}, ${wholeMomentOf(run.startedAt)}`,
							)
							.slice(-20)
							.join("\n")}
					>
						{item.runs.length > 1 && `${item.runs.length} runs, last `}
						{last.name} <small>{localTimeOf(last.startedAt)}</small>
					</span>
				</StoreLine>
			</div>
		);
	};
	return (
		<div
			className="dt-pane list store-list"
			ref={ref}
			style={column.style}
			data-testid="store-items"
			data-component="store-items"
		>
			<div className="dt-head">
				<span>item</span>
				<span>what the runs did</span>
				<span>runs</span>
				<span className="col-by">step</span>
			</div>
			{props.reading}
			{props.none}
			<div className="dt-list">
				{first.map(line)}
				{folds.map((fold) => {
					const named = namespaceWords(fold.namespace);
					const isOpened = props.readsShown[named] !== undefined;
					// the one opened by the keys is shown whatever its place
					const shown = isOpened
						? Math.max(
								props.readsShown[named] ?? 0,
								1 + fold.reads.findIndex(({ open }) => open === opened),
							)
						: 0;
					return (
						<div key={named} data-testid="store-read-fold">
							<button
								type="button"
								className="store-reads"
								aria-expanded={isOpened}
								data-testid="store-reads"
								onClick={() =>
									props.onReads(named, isOpened ? 0 : READS_AT_ONCE)
								}
							>
								<span aria-hidden="true">{isOpened ? "▾" : "▸"}</span>
								{fold.reads.length.toLocaleString("en-US")} read in {named}
							</button>
							{fold.reads.slice(0, shown).map(line)}
							{isOpened && fold.reads.length > shown && (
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
		</div>
	);
}

/** An item that the list shows: one of a fold only once the fold is opened. */
export const isItemListed = (
	item: ItemRow,
	readsShown: Record<string, number>,
) => isFirst(item) || readsShown[namespaceWords(item.namespace)] !== undefined;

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
function ByCell(props: { row: StoreRow; op?: StoreRowOp }) {
	const { row, op } = props;
	const isWrite = op
		? op.op === "put" || op.op === "delete"
		: row.writers.length > 0;
	const nodes = op ? [nodeWordsOf(op)] : isWrite ? row.writers : row.readers;
	return (
		<span
			className={isWrite ? "col-by" : "col-by still"}
			title={`${isWrite ? "written" : "read"} by ${nodes.join(", ")}`}
		>
			{nodes.join(", ")}
		</span>
	);
}

function StoreLine(props: {
	row: StoreRow;
	open: boolean;
	openKey: string;
	kind: StoreKind;
	onOpen: () => void;
	title?: string;
	name: ReactNode;
	words: RowWords;
	miss?: boolean;
	/** A search outside the seed that found items (T112). */
	outside?: boolean;
	/** One operation's line: its node, not the item's. */
	op?: StoreRowOp;
	/** The steps, or the runs. */
	children: ReactNode;
}) {
	const { row } = props;
	return (
		<ToolRow
			className={props.open ? "dt-row open" : "dt-row"}
			address={
				row.key === undefined
					? undefined
					: itemAddressOf(row.namespace, row.key)
			}
			expanded={props.open}
			title={props.title}
			testId="store-row"
			component="store-row"
			attributes={{ "data-open-key": props.openKey, "data-kind": props.kind }}
			onOpen={props.onOpen}
		>
			{props.name}
			<MarkedWords
				words={props.words}
				miss={props.miss ?? props.kind === "missed"}
				outside={props.outside}
			/>
			{props.children}
			<ByCell row={row} {...(props.op ? { op: props.op } : {})} />
		</ToolRow>
	);
}
