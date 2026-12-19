// The one grid every list is drawn with, so a list is read the same way wherever it stands. Its columns are as wide as
// what they hold and the room left over comes after the last one, never between two; a head stands as its cells do; a row
// is one line, what is cut read by pointing at it, what is longer under it once pressed; a band is where the grid starts
// and where a group does, and nothing is drawn between rows. Callers say the columns and the rows, and no width or line.
import { type CSSProperties, Fragment, type ReactNode, useState } from "react";
import "./data-grid.css";

/** Text stands left, numbers right, marks in the middle. */
type Holds = "text" | "num" | "mark";

export interface GridColumn<Row> {
	key: string;
	/** Every column that holds something has one; only tags or a live dot go without. */
	head?: ReactNode;
	/** What the head means, on its tooltip. */
	title?: string;
	/** Text unless said. */
	holds?: Holds;
	/** A grid track, when what it holds cannot say its own width (a drawing), or must not go under one. */
	width?: string;
	/** What the row is known by: in the stronger weight. */
	isKey?: boolean;
	cell: (row: Row) => ReactNode;
}

export interface GridGroup<Row> {
	/** Its name, in a band; none, its rows follow the head. */
	name?: ReactNode;
	rows: readonly Row[];
}

/** What a row does and how it stands. */
export interface GridRow {
	isShown?: boolean;
	onOpen?: () => void;
	href?: string;
	/** Read under the row once it is pressed; a row with it opens nothing else. */
	more?: ReactNode;
	testId?: string;
	title?: string;
}

const WIDTH: Record<Holds, string> = {
	text: "minmax(60px, max-content)",
	num: "max-content",
	mark: "minmax(40px, max-content)",
};

/** The grid's tracks: each column's, then the room left over. */
export const tracksOf = (
	columns: readonly Pick<GridColumn<never>, "holds" | "width">[],
): string =>
	[
		...columns.map(({ holds = "text", width }) => width ?? WIDTH[holds]),
		"minmax(0, 1fr)",
	].join(" ");

const cellClass = <Row,>({ holds = "text", isKey }: GridColumn<Row>) =>
	`dg-${holds}${isKey ? " dg-key" : ""}`;

export function DataGrid<Row>(props: {
	/** Its name on the page, and for a reader who does not see it. */
	component: string;
	label: string;
	columns: readonly GridColumn<Row>[];
	groups: readonly GridGroup<Row>[];
	keyOf: (row: Row) => string;
	rowOf?: (row: Row) => GridRow;
}) {
	const { columns, groups, keyOf } = props;
	return (
		<section
			className="dg"
			aria-label={props.label}
			data-component={props.component}
			style={{ "--dg-tracks": tracksOf(columns) } as CSSProperties}
		>
			{columns.some((each) => each.head) && (
				<div className="dg-row dg-head">
					{columns.map((each) => (
						<span key={each.key} className={cellClass(each)} title={each.title}>
							{each.head}
						</span>
					))}
				</div>
			)}
			{groups.map(({ name, rows }, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a grid's groups keep their order
				<Fragment key={at}>
					{name !== undefined && (
						<div className="dg-row dg-group">
							<span>{name}</span>
						</div>
					)}
					{rows.map((row) => (
						<Line key={keyOf(row)} row={row} columns={columns}>
							{props.rowOf?.(row) ?? {}}
						</Line>
					))}
				</Fragment>
			))}
		</section>
	);
}

function Line<Row>(props: {
	row: Row;
	columns: readonly GridColumn<Row>[];
	children: GridRow;
}) {
	const { isShown, onOpen, href, more, testId, title } = props.children;
	const [isOpen, setOpen] = useState(false);
	const cells = props.columns.map((each) => (
		<span key={each.key} className={cellClass(each)}>
			{each.cell(props.row)}
		</span>
	));
	const own = {
		className: `dg-row${isShown ? " on" : ""}`,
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
					type="button"
					aria-expanded={isOpen}
					onClick={() => setOpen(!isOpen)}
				>
					{cells}
				</button>
				{isOpen && <div className="dg-more">{more}</div>}
			</>
		);
	if (onOpen)
		return (
			<button
				{...own}
				type="button"
				aria-current={isShown ? "true" : undefined}
				onClick={onOpen}
			>
				{cells}
			</button>
		);
	return <div {...own}>{cells}</div>;
}
