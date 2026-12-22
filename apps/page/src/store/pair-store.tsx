// A pair's store, under its two outputs (store-capture §5): one grid aligned by item, what the seed held and what each
// side left there; where the two differ first, what both left alike and what neither changed in their own folds. A row
// pressed opens the item beside the grid where there is room, under it where there is not: the seed, each side against
// it, the version against the original.
import type { StoreView } from "@graph-bench/contracts";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useWidth } from "../lib/clock";
import { DataGrid, type GridColumn, type GridGroup } from "../lib/data-grid";
import { JsonViewer, ValueDiff } from "../lib/json-viewer";
import { isTextField } from "../lib/text-field";
import { AddressCell } from "./address-cell";
import {
	type CellWords,
	changeCountsOf,
	type PairRow,
	type PairSide,
	pairRowsOf,
	seedCellOf,
	sideCellOf,
} from "./pair-rows";
import { namespaceWords, sharedSegmentsOf } from "./store-rows";
import { isSame } from "./value-change";
import "./pair-store.css";

/** From this width on, an item opened stands beside the grid, under it below; and a row shows its whole namespace. */
const BESIDE_FROM = 1000;
/** The rows of a fold shown at a time. */
const ROWS_AT_ONCE = 50;
/** The least an item and a side are read in; one character of the 12 px mono. */
const ITEM_LEAST = 110;
const VALUE_LEAST = 96;
const MONO = 7.25;
/** A side's head on one line: its counts' characters (12 px), the gap and the cell's room around them. */
const COUNT_CHARACTER = 7;
const HEAD_AROUND = 28;
/** The opened item beside the grid, as pair-store.css's `.pst-split.beside` sets it: its share, its least, the gap. */
const PANE_SHARE = 0.42;
const PANE_LEAST = 360;
const SPLIT_GAP = 12;

type Fold = "same" | "unchanged";

export function PairStore(props: {
	/** The original's store; the version's, once it is replayed. */
	a: StoreView;
	b?: StoreView;
	labels: readonly [string, string];
}) {
	const { a, b, labels } = props;
	const rows = useMemo(() => pairRowsOf(a, b), [a, b]);
	const { ref, width } = useWidth<HTMLElement>();
	const [opened, setOpened] = useState<string>();
	const [folds, setFolds] = useState<Record<Fold, number>>({
		same: 0,
		unchanged: 0,
	});
	const pane = useRef<HTMLDivElement>(null);
	const row = rows.find((each) => each.open === opened);
	const isWide = width >= BESIDE_FROM;
	const close = () => {
		const was = opened;
		setOpened(undefined);
		ref.current
			?.querySelector<HTMLElement>(`[data-line="${CSS.escape(was ?? "")}"]`)
			?.focus({ preventScroll: isWide });
	};
	const closing = useRef(close);
	closing.current = close;
	useEffect(() => {
		if (!row) return;
		// before the page's own Escape, which closes the case
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented) return;
			if (isTextField(event.target)) return;
			event.preventDefault();
			closing.current();
		};
		addEventListener("keydown", onKey, true);
		return () => removeEventListener("keydown", onKey, true);
	}, [row]);
	// under the grid, what was pressed for is brought into sight
	useEffect(() => {
		if (opened && !isWide) pane.current?.scrollIntoView({ block: "nearest" });
	}, [opened, isWide]);
	const shared = useMemo(
		() => sharedSegmentsOf(rows.map((each) => each.namespace)),
		[rows],
	);
	// as wide whatever comes in: the three values alike where their heads fit, the item the rest, its whole address where
	// there is room
	const room =
		(isWide && row
			? width - SPLIT_GAP - Math.max(PANE_LEAST, width * PANE_SHARE)
			: width) - 2;
	const address = Math.max(
		...rows.map(
			(each) =>
				[
					...each.namespace.filter(
						(_, at) => isWide || at === 0 || !shared.has(at),
					),
					each.key,
				].join(" › ").length,
		),
	);
	const item = Math.min(
		Math.max(ITEM_LEAST, Math.ceil(address * MONO) + 20),
		room * 0.4,
	);
	const counts = [changeCountsOf(a), b ? changeCountsOf(b) : ""] as const;
	// a side's head never goes over two lines (V2-21): the item gives way first
	const headWidth = Math.max(
		...labels.map((label, at) =>
			Math.ceil(
				label.length * MONO +
					(counts[at] ?? "").length * COUNT_CHARACTER +
					HEAD_AROUND,
			),
		),
	);
	const value = Math.max(VALUE_LEAST, Math.floor((room - item) / 3));
	// the two sides as wide as their heads, the seed giving way to keep the item's room
	const side = Math.max(value, headWidth);
	const seed = Math.max(VALUE_LEAST, value - 2 * (side - value));
	const columns: GridColumn<PairRow>[] = [
		{
			key: "item",
			head: "item",
			isKey: true,
			fills: true,
			least: ITEM_LEAST,
			cell: (each) => (
				<AddressCell
					segments={each.namespace}
					shared={shared}
					name={each.key}
				/>
			),
		},
		{
			key: "seed",
			head: "seed",
			width: seed,
			isTwoLines: true,
			cell: (each) => <Cell words={seedCellOf(each)} />,
		},
		{
			key: "a",
			head: <SideHead label={labels[0]} counts={counts[0]} />,
			width: side,
			isTwoLines: true,
			cell: (each) => <Cell words={sideCellOf(each, each.a, each.b)} />,
		},
		{
			key: "b",
			head: <SideHead label={labels[1]} counts={counts[1]} />,
			width: side,
			isTwoLines: true,
			cell: (each) =>
				each.b ? (
					<Cell words={sideCellOf(each, each.b, each.a)} />
				) : (
					<span className="pst-quiet">not replayed yet</span>
				),
		},
	];
	const inFold = (fold: Fold, name: string): GridGroup<PairRow>[] => {
		const held = rows.filter((each) => each.group === fold);
		if (!b || held.length === 0) return [];
		const shown = folds[fold];
		return [
			{
				name: (
					<FoldButton
						isOpen={shown > 0}
						onToggle={() =>
							setFolds({ ...folds, [fold]: shown > 0 ? 0 : ROWS_AT_ONCE })
						}
						testId={`pair-store-${fold}`}
					>
						{name} <span>{held.length}</span>
					</FoldButton>
				),
				rows: held.slice(0, shown),
			},
			...(shown > 0 && held.length > shown
				? [
						{
							name: (
								<FoldButton
									isMore
									onToggle={() =>
										setFolds({ ...folds, [fold]: shown + ROWS_AT_ONCE })
									}
								>
									{Math.min(ROWS_AT_ONCE, held.length - shown)} more of{" "}
									{held.length - shown}
								</FoldButton>
							),
							rows: [],
						},
					]
				: []),
		];
	};
	const groups: GridGroup<PairRow>[] = [
		{ rows: rows.filter((each) => each.group === "differ") },
		...inFold("same", "same on both sides"),
		...inFold("unchanged", "unchanged by both"),
	];
	return (
		<section
			className="pst"
			ref={ref}
			aria-label="the store"
			data-component="PairStore"
			data-testid="pair-store"
		>
			<header className="pst-top">
				<h3>Store</h3>
				{(a.seededFrom ?? b?.seededFrom) && (
					<span
						className="xp-faint"
						title={a.seedNamespaces
							.map(
								({ namespace, size }) =>
									`${namespaceWords(namespace)}: ${size} ${size === 1 ? "item" : "items"}`,
							)
							.join("\n")}
					>
						seeded from {a.seededFrom ?? b?.seededFrom}
					</span>
				)}
			</header>
			<div className={row && isWide ? "pst-split beside" : "pst-split"}>
				<DataGrid
					component="PairStoreGrid"
					label="each item: the seed, and what each side left"
					columns={columns}
					groups={groups}
					keyOf={(each) => each.open}
					rowOf={(each) => ({
						isShown: each.open === opened,
						testId: "pair-store-row",
						title: `${namespaceWords(each.namespace)} › ${each.key}`,
						onOpen: () =>
							setOpened(each.open === opened ? undefined : each.open),
					})}
				/>
				{rows.length === 0 && <p className="pst-quiet">No item changed.</p>}
				{row && (
					<div
						className="pst-pane"
						ref={pane}
						data-component="PairStoreItem"
						data-testid="pair-store-item"
					>
						<PairItem row={row} labels={labels} onClose={close} />
					</div>
				)}
			</div>
		</section>
	);
}

function SideHead(props: { label: string; counts: string }) {
	return (
		<>
			<code>{props.label}</code>
			{props.counts && (
				<span className="pst-counts" title="added, edited, removed">
					{" "}
					{props.counts.split(" ").map((count) => (
						<b key={count} className={MARK_CLASS[count[0] as Mark]}>
							{count}{" "}
						</b>
					))}
				</span>
			)}
		</>
	);
}

type Mark = "+" | "~" | "−";
const MARK_CLASS: Record<Mark, string> = {
	"+": "add",
	"~": "edit",
	"−": "del",
};

function Cell(props: { words: CellWords }) {
	const { mark, text, quiet } = props.words;
	return (
		<span className={quiet ? "dg-words pst-quiet" : "dg-words"} title={text}>
			{mark && <b className={`store-mark ${MARK_CLASS[mark]}`}>{mark}</b>}
			{text}
		</span>
	);
}

function FoldButton(props: {
	isOpen?: boolean;
	isMore?: boolean;
	onToggle: () => void;
	testId?: string;
	children: ReactNode;
}) {
	return (
		<button
			type="button"
			className={props.isMore ? "pst-fold more" : "pst-fold"}
			aria-expanded={props.isMore ? undefined : props.isOpen}
			data-testid={props.testId}
			onClick={props.onToggle}
		>
			{!props.isMore && (
				<span aria-hidden="true">{props.isOpen ? "▾" : "▸"}</span>
			)}
			{props.children}
		</button>
	);
}

/** A side's value at its end, as a diff reads it: absent where it holds none. */
const endOf = (side: PairSide) => (side.has ? side.value : undefined);

function Against(props: {
	name: string;
	old: unknown;
	now: unknown;
	path: string;
	same: string;
}) {
	return (
		<section>
			<h4>{props.name}</h4>
			{isSame(props.old, props.now) ? (
				<p className="pst-quiet">{props.same}</p>
			) : (
				<ValueDiff old={props.old} now={props.now} path={props.path} />
			)}
		</section>
	);
}

function PairItem(props: {
	row: PairRow;
	labels: readonly [string, string];
	onClose: () => void;
}) {
	const { row, labels } = props;
	const [original, version] = labels;
	const seed = row.seed.had ? row.seed.value : undefined;
	return (
		<>
			<div className="pst-head">
				<span
					className="pst-at"
					title={`${namespaceWords(row.namespace)} › ${row.key}`}
				>
					<i>{namespaceWords(row.namespace)} › </i>
					{row.key}
				</span>
				<button
					type="button"
					aria-label="close"
					title="close (Esc)"
					onClick={props.onClose}
				>
					×
				</button>
			</div>
			<section>
				<h4>Seed</h4>
				{row.seed.had ? (
					<JsonViewer
						key={row.open}
						value={row.seed.value}
						path={row.key}
						openDepth={1}
						toolbar={false}
					/>
				) : (
					<p className="pst-quiet">not in the seed</p>
				)}
			</section>
			<Against
				name={`${original} against the seed`}
				old={seed}
				now={endOf(row.a)}
				path={row.key}
				same="unchanged"
			/>
			{row.b ? (
				<>
					<Against
						name={`${version} against the seed`}
						old={seed}
						now={endOf(row.b)}
						path={row.key}
						same="unchanged"
					/>
					<Against
						name={`${version} against ${original}`}
						old={endOf(row.a)}
						now={endOf(row.b)}
						path={row.key}
						same="the same"
					/>
				</>
			) : (
				<section>
					<h4>{version} against the seed</h4>
					<p className="pst-quiet">not replayed yet</p>
				</section>
			)}
		</>
	);
}
