// Every comparison a version is part of, one line each, on demand: what it was read against, its marks, when. One opens in
// its place; one of another version against this one opens that version.
import type {
	OverviewComparison,
	OverviewExperiment,
} from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { countOf } from "../lib/amount-words";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { useDismiss } from "../lib/dismiss";
import { criterionColumnsOf } from "./criterion-column";
import { dayTimeOf } from "./verdict-figures";
import { Tag } from "./verdict-parts";
import { comparisonsWith } from "./version-list";

/** What a comparison that confirms its version is called. */
export const CONFIRMING_WORD = "confirmation";

const columnsOf = (
	{ questions }: OverviewExperiment,
	version: string,
): GridColumn<OverviewComparison>[] => [
	{
		key: "against",
		head: "Against",
		cell: ({ a, b }) =>
			b === version ? (
				<code>{a}</code>
			) : (
				<>
					<code>{b}</code> <span className="xp-faint">against it</span>
				</>
			),
	},
	...criterionColumnsOf<OverviewComparison>(
		questions,
		({ verdicts }) => verdicts,
	),
	{
		key: "confirming",
		cell: ({ isConfirming }) => isConfirming && <Tag>{CONFIRMING_WORD}</Tag>,
	},
	{
		key: "judged",
		head: "Judged",
		holds: "num",
		cell: ({ at }) => <span className="xp-faint">{dayTimeOf(at)}</span>,
	},
];

export function ComparisonsGrid(props: {
	experiment: OverviewExperiment;
	version: string;
	shown: number;
	onComparison: (n: number) => void;
}) {
	return (
		<DataGrid
			component="ComparisonsRun"
			label="comparisons"
			columns={columnsOf(props.experiment, props.version)}
			groups={[{ rows: comparisonsWith(props.experiment, props.version) }]}
			keyOf={({ n }) => String(n)}
			rowOf={({ n }) => ({
				testId: `comparison-${n}`,
				isShown: n === props.shown,
				onOpen: () => props.onComparison(n),
			})}
		/>
	);
}

/** The widest its button says: its room is held, so that no link beside it moves as a comparison comes. */
const WIDEST_COMPARISONS = "88 comparisons ▾";

/** The place the button will have. */
export const ComparisonsToCome = () => (
	<span className="xp-to-come" aria-hidden="true">
		{WIDEST_COMPARISONS}
	</span>
);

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
				{countOf(
					comparisonsWith(props.experiment, props.version).length,
					"comparison",
				)}{" "}
				▾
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
