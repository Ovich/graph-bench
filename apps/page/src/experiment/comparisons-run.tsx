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
import { CriterionName } from "./criterion-name";
import { dayTimeOf } from "./verdict-figures";
import { ResultMark, Tag } from "./verdict-parts";
import { comparisonsWith } from "./version-list";

/** What a comparison was drawn on, when it was to confirm. */
export const SET_WORDS = { test: "held back", fresh: "fresh replays" } as const;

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
	...questions.map(
		(question): GridColumn<OverviewComparison> => ({
			key: `on ${question.name}`,
			head: <CriterionName name={question.name} asked={question} />,
			holds: "mark",
			givesWay: 1,
			least: 40,
			cell: ({ verdicts }) => (
				<ResultMark
					verdict={verdicts.find((each) => each.reading === question.name)}
				/>
			),
		}),
	),
	{
		key: "set",
		cell: ({ set }) => set && <Tag>{SET_WORDS[set]}</Tag>,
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
				className="xp-link"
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
