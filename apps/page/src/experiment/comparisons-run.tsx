// What a version can be read against, one line each, on demand: what its head's "against" offers and, under each, what the
// same two came to on an earlier rubric, with the marks of each and when. One opens in its place.
import type {
	OverviewComparison,
	OverviewExperiment,
} from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { countOf } from "../lib/amount-words";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { useDismiss } from "../lib/dismiss";
import { Explained } from "../lib/explained";
import { criterionColumnsOf } from "./criterion-column";
import { CONFIRMATION_TIP } from "./mark-tips";
import { dayTimeOf } from "./verdict-figures";
import { EarlierRubricTag, Tag } from "./verdict-parts";

/** What a comparison that confirms its version is called. */
export const CONFIRMING_WORD = "confirmation";

/** Whether a newer one of the same two is there: this one was judged on an earlier rubric. */
export const isEarlierOf = (
	all: readonly OverviewComparison[],
	{ n, a, isConfirming }: Pick<OverviewComparison, "n" | "a" | "isConfirming">,
): boolean =>
	all.some(
		(each) => each.a === a && each.isConfirming === isConfirming && each.n > n,
	);

/** One of them, or the one to come: nothing judged, nothing to open. */
type ComparisonLine = Pick<OverviewComparison, "a" | "verdicts"> &
	Partial<Pick<OverviewComparison, "n" | "at" | "isConfirming">>;

const columnsOf = (
	{ questions }: OverviewExperiment,
	isEarlier: (line: ComparisonLine) => boolean,
): GridColumn<ComparisonLine>[] => [
	{
		key: "against",
		head: "Against",
		cell: ({ a }) => <code>{a}</code>,
	},
	...criterionColumnsOf<ComparisonLine>(questions, ({ verdicts }) => verdicts),
	{
		key: "confirming",
		cell: (line) => (
			<>
				{line.isConfirming && (
					<Tag>
						<Explained isInControl isToldFirst says={CONFIRMATION_TIP}>
							{CONFIRMING_WORD}
						</Explained>
					</Tag>
				)}
				{isEarlier(line) && <EarlierRubricTag />}
			</>
		),
	},
	{
		key: "judged",
		head: "Judged",
		holds: "num",
		cell: ({ at }) => (
			<span className="xp-faint">{at ? dayTimeOf(at) : "not judged"}</span>
		),
	},
];

export function ComparisonsGrid(props: {
	experiment: OverviewExperiment;
	/** What it is compared with. */
	against: string;
	/** The comparisons it can be read in, those by an earlier rubric too; none before the first. */
	sides: readonly OverviewComparison[];
	shown?: number | undefined;
	onComparison: (n: number) => void;
}) {
	const lines: readonly ComparisonLine[] = props.sides.length
		? props.sides
		: [{ a: props.against, verdicts: [] }];
	return (
		<DataGrid
			component="ComparisonsRun"
			label="comparisons"
			columns={columnsOf(
				props.experiment,
				({ n, a, isConfirming }) =>
					n !== undefined &&
					a !== undefined &&
					isEarlierOf(props.sides, {
						n,
						a,
						...(isConfirming ? { isConfirming } : {}),
					}),
			)}
			groups={[{ rows: lines }]}
			keyOf={({ n }) => String(n ?? "to come")}
			rowOf={({ n }) =>
				n === undefined
					? {}
					: {
							testId: `comparison-${n}`,
							isShown: n === props.shown,
							onOpen: () => props.onComparison(n),
						}
			}
		/>
	);
}

/** The widest its button says: its room is held, so that no link beside it moves as a comparison comes. */
const WIDEST_COMPARISONS = "8 comparisons ▾";

/** The edge kept between the list and the window's. */
const EDGE = 12;

export function ComparisonsRun(props: Parameters<typeof ComparisonsGrid>[0]) {
	const root = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const [isOpen, setOpen] = useState(false);
	const close = () => setOpen(false);
	useDismiss(isOpen, root, close);
	// under its button, whole in the window; gone when what is under it moves
	useEffect(() => {
		const [list, from] = [root.current, button.current];
		if (!isOpen || !list || !from) return;
		const box = from.getBoundingClientRect();
		const most = innerWidth - list.offsetWidth - EDGE;
		list.style.left = `${Math.max(EDGE, Math.min(box.left, most))}px`;
		list.style.top = `${box.bottom + 6}px`;
		addEventListener("resize", close);
		return () => removeEventListener("resize", close);
	});
	return (
		<>
			<button
				type="button"
				className="xp-link xp-room"
				data-room={WIDEST_COMPARISONS}
				ref={button}
				aria-expanded={isOpen}
				data-testid="comparisons-run"
				// the press that closes the list by itself does not open it again
				onMouseDown={(event) => isOpen && event.stopPropagation()}
				onClick={() => setOpen(!isOpen)}
			>
				{countOf(props.sides.length || 1, "comparison")} ▾
			</button>
			{isOpen &&
				createPortal(
					<div className="xp xp-over" ref={root}>
						<ComparisonsGrid
							{...props}
							onComparison={(n) => {
								close();
								props.onComparison(n);
							}}
						/>
					</div>,
					document.body,
				)}
		</>
	);
}
