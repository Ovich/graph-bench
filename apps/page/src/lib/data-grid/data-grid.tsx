// The one grid every list is drawn with, so a list is read the same way wherever it stands. Its columns are as wide as
// what they hold, or as they are told where that changes while it is read, and the room left over comes after the last one,
// or to the one that fills; where there is too little they give
// way in an order, names last, and a head goes over two lines, three at the last, never cut; a head stands as its cells do; a row is one line,
// but for what is there to be read; what is cut is read by pointing at it, what is longer under it once pressed; its columns' names stand in a band, each group's in one of its own, and nothing is
// drawn between rows. Callers say the columns, the rows and which column gives way first; no width, no line.
import {
	type CSSProperties,
	Fragment,
	type KeyboardEvent,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { type ColumnFit, fitted, headLeast } from "./fitted";
import "./data-grid.css";

/** Text stands left, numbers right, marks in the middle. */
type Holds = "text" | "num" | "mark";

export interface GridColumn<Row> extends ColumnFit {
	key: string;
	/** Every column that holds something has one; only tags or a live dot go without. */
	head?: ReactNode;
	/** What the head means, on its tooltip. */
	title?: string;
	/** Text unless said. */
	holds?: Holds;
	/** What the row is known by: in the stronger weight. */
	isKey?: boolean;
	/** With too little room for them all it stays in place while the others go sideways: the first ones of a grid. */
	stays?: boolean;
	/** There to be read: it takes the lines it needs, never cut. */
	isRead?: boolean;
	/** Its words, marked `dg-words`, go over a second line before they are cut. */
	isTwoLines?: boolean;
	cell: (row: Row) => ReactNode;
}

export interface GridGroup<Row> {
	/** Its name, in a band over its rows; none, they follow the head. */
	name?: ReactNode;
	/** What some columns hold in its rows, by their keys, where it is not what the head says: beside its name, over them. */
	heads?: Readonly<Record<string, ReactNode>>;
	rows: readonly Row[];
}

/** What a row does and how it stands. */
export interface GridRow {
	isShown?: boolean;
	/** Its place is held for what isn't there yet: a dashed outline. */
	isToCome?: boolean;
	onOpen?: () => void;
	/** It opens rows after it, there now or not. */
	isUnfolded?: boolean;
	href?: string;
	/** Read under the row once it is pressed, closed again by Esc; a row with it opens nothing else. */
	more?: ReactNode;
	/** Its name on the page. */
	component?: string;
	testId?: string;
	title?: string;
	/** Said over several columns, from one to another by their keys, where their cells would be. */
	across?: { from: string; to: string; says: ReactNode };
	/** Read on a line of its own under the row's cells, across every column: words too long for a column's room. */
	under?: ReactNode;
	/** The same, over them: what the row is of, read first. */
	over?: ReactNode;
}

/** After the last column, the room left over. */
const REST = "minmax(0, 1fr)";

/** The tracks as they are asked: whole, or cut to their least by one that cannot measure. */
export const tracksOf = (columns: readonly ColumnFit[]): string =>
	[
		...columns.map(({ least }) =>
			least === undefined ? "max-content" : `minmax(${least}px, max-content)`,
		),
		REST,
	].join(" ");

const pen = () => document.createElement("canvas").getContext("2d");

/** What holds a cell's words, in the font they are drawn with. */
function wordIn(cell: Element): Element {
	const [first] = cell.children;
	return first && first.textContent === cell.textContent ? wordIn(first) : cell;
}

/** What a head says, and what it says at another moment where it keeps the room of that. */
function wordsOf(cell: HTMLElement): string[] {
	const own = cell.textContent ?? "";
	const kept = cell.querySelector<HTMLElement>("[data-room]");
	if (!kept) return [own];
	const before = own.slice(0, own.length - (kept.textContent ?? "").length);
	return [own, before + (kept.dataset.room ?? "")];
}

/** The least each head takes, its cell's room around it with it. */
function headsIn(
	box: HTMLElement,
	columns: readonly ColumnFit[],
	lines: number,
): number[] {
	const cells = box.querySelectorAll<HTMLElement>(":scope > .dg-head > span");
	const drawn = pen();
	return [...cells].map((cell, at) => {
		// one with a choice in it is as wide as its column
		if (!drawn || !cell.textContent || cell.querySelector("select")) return 0;
		const style = getComputedStyle(cell);
		const { fontWeight, fontSize, fontFamily } = getComputedStyle(wordIn(cell));
		// its parts: with tabular figures the whole `font` reads empty
		drawn.font = `${fontWeight} ${fontSize} ${fontFamily}`;
		const words = Math.max(
			...wordsOf(cell).map((said) =>
				headLeast(
					said,
					(each) => Math.ceil(drawn.measureText(each).width),
					columns[at]?.hasHeadInOneLine ? 1 : lines,
				),
			),
		);
		// its own room, and what its parts keep between them
		const around = [
			style.paddingLeft,
			style.paddingRight,
			...[...cell.children].flatMap((part) => {
				const its = getComputedStyle(part);
				return [its.marginLeft, its.marginRight];
			}),
		]
			.map(Number.parseFloat)
			.reduce((sum, each) => sum + each, 0);
		return words + around + 1;
	});
}

/** Gives each column its width in the room there is: at each drawing, and as the room changes. */
function useFitted(
	columns: readonly Pick<GridColumn<never>, "stays" | keyof ColumnFit>[],
	onLeast?: (width: number) => void,
) {
	const grid = useRef<HTMLElement>(null);
	const fit = useRef(() => {});
	fit.current = () => {
		const box = grid.current;
		if (!box) return;
		const draw = (tracks: string) =>
			box.style.setProperty("--dg-fitted", tracks);
		draw([...columns.map(() => "max-content"), REST].join(" "));
		const natural = getComputedStyle(box)
			.gridTemplateColumns.split(" ")
			.slice(0, columns.length)
			.map(Number.parseFloat)
			// up to a whole pixel: the style tells less than what they take, and the last word would go to a second line
			.map((width, at) => Math.max(Math.ceil(width), columns[at]?.room ?? 0));
		// not drawn yet: there is nothing to measure
		if (natural.some(Number.isNaN)) return;
		const heads = [headsIn(box, columns, 2), headsIn(box, columns, 3)];
		const widths = fitted(columns, natural, heads, box.clientWidth);
		onLeast?.(
			fitted(columns, natural, heads, 0).reduce((sum, each) => sum + each, 0),
		);
		draw([...widths.map((width) => `${width}px`), REST].join(" "));
		// still too many: the grid goes sideways within itself, never past its edge, those that stay each after the one before
		const isWide =
			widths.reduce((sum, width) => sum + width, 0) > box.clientWidth + 1;
		box.classList.toggle("wide", isWide);
		widths.reduce((left, width, at) => {
			if (columns[at]?.stays)
				box.style.setProperty(`--dg-left-${at}`, `${left}px`);
			return left + width;
		}, 0);
	};
	useLayoutEffect(() => fit.current());
	useEffect(() => {
		const watch = new ResizeObserver(() => fit.current());
		if (grid.current) watch.observe(grid.current);
		// the widths are the words': measured again once their own font is there
		void document.fonts.ready.then(() => fit.current());
		return () => watch.disconnect();
	}, []);
	return grid;
}

const cellClass = <Row,>({
	holds = "text",
	isKey,
	isRead,
	stays,
	isTwoLines,
}: GridColumn<Row>) =>
	`dg-${holds}${isTwoLines ? " dg-two" : ""}${isKey ? " dg-key" : ""}${isRead ? " dg-read" : ""}${stays ? " dg-stay" : ""}`;

const stayOf = <Row,>({ stays }: GridColumn<Row>, at: number) =>
	stays ? { style: { left: `var(--dg-left-${at})` } } : {};

export function DataGrid<Row>(props: {
	/** Its name on the page, and for a reader who does not see it. */
	component: string;
	label: string;
	columns: readonly GridColumn<Row>[];
	groups: readonly GridGroup<Row>[];
	keyOf: (row: Row) => string;
	rowOf?: (row: Row) => GridRow;
	/** The least it is read in without going sideways, as it is measured: for a caller that has another form for less. */
	onLeast?: (width: number) => void;
}) {
	const { columns, groups, keyOf } = props;
	const grid = useFitted(columns, props.onLeast);
	return (
		<section
			ref={grid}
			className="dg"
			aria-label={props.label}
			data-component={props.component}
			style={{ "--dg-tracks": tracksOf(columns) } as CSSProperties}
		>
			{columns.some((each) => each.head) && (
				<div className="dg-row dg-head">
					{columns.map((each, at) => (
						<span
							key={each.key}
							className={cellClass(each)}
							title={each.title}
							{...stayOf(each, at)}
						>
							{each.head}
						</span>
					))}
				</div>
			)}
			{groups.map(({ name, heads, rows }, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a grid's groups keep their order
				<Fragment key={at}>
					{name !== undefined && (
						<div className={`dg-row dg-group${heads ? " dg-heads" : ""}`}>
							{heads ? (
								columns.map((each, place) => (
									<span
										key={each.key}
										className={cellClass(each)}
										{...stayOf(each, place)}
									>
										{place ? heads[each.key] : name}
									</span>
								))
							) : (
								<span>{name}</span>
							)}
						</div>
					)}
					{rows.map((row) => (
						<Line
							key={keyOf(row)}
							name={keyOf(row)}
							row={row}
							columns={columns}
						>
							{props.rowOf?.(row) ?? {}}
						</Line>
					))}
				</Fragment>
			))}
		</section>
	);
}

function Line<Row>(props: {
	name: string;
	row: Row;
	columns: readonly GridColumn<Row>[];
	children: GridRow;
}) {
	const {
		isShown,
		isToCome,
		onOpen,
		isUnfolded,
		href,
		more,
		component,
		testId,
		title,
		across,
		under,
		over,
	} = props.children;
	const [isOpen, setOpen] = useState(false);
	const opener = useRef<HTMLButtonElement>(null);
	// Esc closes what the row opened, from the row or from within, the focus back on the row
	const closeOnEscape = (event: KeyboardEvent) => {
		if (event.key !== "Escape" || !isOpen) return;
		event.preventDefault();
		setOpen(false);
		opener.current?.focus();
	};
	const placeOf = (key?: string) =>
		props.columns.findIndex((each) => each.key === key);
	const [from, to] = [placeOf(across?.from), placeOf(across?.to)];
	const columnCells = props.columns.map((each, at) =>
		across && at === from ? (
			<span
				key={each.key}
				className="dg-across"
				style={{ gridColumn: `span ${to - from + 1}` }}
			>
				{across.says}
			</span>
		) : across && at > from && at <= to ? null : (
			<span key={each.key} className={cellClass(each)} {...stayOf(each, at)}>
				{each.cell(props.row)}
			</span>
		),
	);
	const cells = (
		<>
			{over !== undefined && <span className="dg-over">{over}</span>}
			{columnCells}
			{under !== undefined && <span className="dg-under">{under}</span>}
		</>
	);
	const own = {
		className: `dg-row${isShown ? " on" : ""}${isToCome ? " to-come" : ""}`,
		"data-line": props.name,
		"data-component": component,
		"data-testid": testId,
		title,
	};
	if (href)
		return (
			<a {...own} href={href}>
				{cells}
			</a>
		);
	if (more !== undefined)
		return (
			<>
				<button
					{...own}
					ref={opener}
					type="button"
					aria-expanded={isOpen}
					onClick={() => setOpen(!isOpen)}
					onKeyDown={closeOnEscape}
				>
					{cells}
				</button>
				{isOpen && (
					// biome-ignore lint/a11y/noStaticElementInteractions: Esc pressed within what the row opened closes it
					<div className="dg-more" onKeyDown={closeOnEscape}>
						{more}
					</div>
				)}
			</>
		);
	if (onOpen)
		return (
			<button
				{...own}
				type="button"
				aria-current={isShown ? "true" : undefined}
				aria-expanded={isUnfolded}
				onClick={onOpen}
			>
				{cells}
			</button>
		);
	return <div {...own}>{cells}</div>;
}
