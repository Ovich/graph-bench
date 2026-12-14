// What a grade is given on, one press from the graph: each criterion with its question, and what the numbers mean.
import { GRADE_SCALE, type Rubric } from "@graph-bench/contracts";
import { useRef, useState } from "react";
import { countOf } from "../../lib/amount-words";
import { useDismiss } from "../../lib/dismiss";

export function RubricButton(props: { rubric: Rubric }) {
	const { criteria, judge } = props.rubric;
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	useDismiss(open, root, () => setOpen(false));
	return (
		<div className="cp-rubric" ref={root}>
			<button
				type="button"
				className="cp-link"
				aria-expanded={open}
				data-testid="rubric-button"
				onClick={() => setOpen(!open)}
			>
				graded on {countOf(criteria.length, "criterion", "criteria")}
			</button>
			{open && (
				<div className="cp-sheet" data-component="experiment-rubric">
					<table className="cp-grades">
						<tbody>
							{criteria.map((criterion) => (
								<tr key={criterion.name}>
									<th>
										{criterion.name}
										<small>{criterion.asks}</small>
									</th>
								</tr>
							))}
						</tbody>
					</table>
					<ScaleWords />
					{judge && <p>the judge's own instructions: {judge}</p>}
				</div>
			)}
		</div>
	);
}

/** What the numbers from 1 to 10 mean, to the judges and here. */
export const ScaleWords = () => (
	<dl className="cp-scale">
		{GRADE_SCALE.map(([grade, words]) => (
			<div key={grade}>
				<dt>{grade}</dt>
				<dd>{words}</dd>
			</div>
		))}
	</dl>
);
