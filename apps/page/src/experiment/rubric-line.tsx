// What the comparisons above it were judged on, as a line of the list (the tag's rubric-line): its number, what changed by
// name and who agreed; unfolded, the rubric itself. One the agent proposes waits for the person, set against the one in
// force.
import {
	changesTextOf,
	type HeldRubric,
	rubricAskedBy,
} from "@graph-bench/contracts";
import { useState } from "react";
import { clockOf, dayOf } from "./overview-figures";
import { RubricTable } from "./start-wizard";
import { Tag } from "./verdict-parts";

export function RubricLine(props: { rubric: HeldRubric; isOpen?: boolean }) {
	const { rubric } = props;
	const [isOpen, setOpen] = useState(props.isOpen ?? false);
	const { n, at, why, words, changes, criteria } = rubric;
	return (
		<section data-component="RubricLine" data-testid={`rubric-line-${n}`}>
			<button
				type="button"
				className="xo-more xo-rubric"
				aria-expanded={isOpen}
				title={`${dayOf(at)} ${clockOf(at)}`}
				onClick={() => setOpen(!isOpen)}
			>
				<span aria-hidden>{isOpen ? "▾" : "▸"}</span>
				<b>rubric {n}</b>
				{!words && <Tag tone="wait">proposed</Tag>}
				<span>{changesTextOf(changes) || `${criteria.length} criteria`}</span>
				<span className="faint">{words && rubricAskedBy(rubric)}</span>
			</button>
			{isOpen && (
				<div className="xo-rubric-open">
					{words && <q>{words}</q>}
					{why && <p className="soft">{why}</p>}
					{words ? (
						<RubricTable criteria={criteria} />
					) : (
						<dl>
							{changes.map(({ name, what, before, now }) => (
								<div key={name}>
									<dt>
										{name} <span className="faint">{what}</span>
									</dt>
									{before && <dd className="faint">{before}</dd>}
									{now && <dd>{now}</dd>}
								</div>
							))}
						</dl>
					)}
				</div>
			)}
		</section>
	);
}
