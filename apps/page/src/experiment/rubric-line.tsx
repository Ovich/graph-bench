// What the comparisons under it were judged on, as their heading: its number, since when, what changed by name; unfolded,
// the questions themselves.
import { changesTextOf, type HeldRubric } from "@graph-bench/contracts";
import { useState } from "react";
import { clockOf, dayOf } from "./overview-figures";
import { RubricTable } from "./rubric-table";

export function RubricLine(props: { rubric: HeldRubric; isOpen?: boolean }) {
	const { n, at, changes, criteria } = props.rubric;
	const [isOpen, setOpen] = useState(props.isOpen ?? false);
	return (
		<section data-component="RubricLine" data-testid={`rubric-line-${n}`}>
			<button
				type="button"
				className="xo-more xo-rubric"
				aria-expanded={isOpen}
				onClick={() => setOpen(!isOpen)}
			>
				<span aria-hidden>{isOpen ? "▾" : "▸"}</span>
				<b>questions {n}</b>
				<span className="faint">
					from {dayOf(at)}, {clockOf(at)}
				</span>
				<span>{changesTextOf(changes) || criteria.length}</span>
			</button>
			{isOpen && (
				<div className="xo-rubric-open">
					<RubricTable criteria={criteria} />
				</div>
			)}
		</section>
	);
}
