// What a grade is given on, one press from the graph, and how it came to be: a rubric changes only by a human, or proposed
// by the agent and agreed by a human. Opened, what was asked before stands beside what is asked now.
import {
	type ExperimentComparisons,
	GRADE_SCALE,
	type Rubric,
} from "@graph-bench/contracts";
import { useRef, useState } from "react";
import { countOf } from "../../lib/amount-words";
import { useDismiss } from "../../lib/dismiss";
import { Moment } from "../idea-parts";

/** A rubric agreed, or one that waits for the human's yes. */
type Shown = Omit<Rubric, "n"> & { n?: number };

export function RubricButton(props: {
	held: Pick<ExperimentComparisons, "rubrics" | "rubricProposed">;
}) {
	const { rubrics, rubricProposed } = props.held;
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	useDismiss(open, root, () => setOpen(false));
	const inForce = rubrics.at(-1);
	if (!inForce) return null;
	return (
		<div className="cp-rubric" ref={root}>
			<button
				type="button"
				className="cp-link"
				aria-expanded={open}
				data-testid="rubric-button"
				onClick={() => setOpen(!open)}
			>
				graded on {countOf(inForce.criteria.length, "criterion", "criteria")}
			</button>
			{open && (
				<RubricSheet
					all={[...rubrics, ...(rubricProposed ? [rubricProposed] : [])]}
					first={rubrics.length - 1}
				/>
			)}
		</div>
	);
}

export type RubricRow = {
	name: string;
	what: "the same" | "reworded" | "added" | "dropped";
	before?: string;
	now?: string;
};
const BY_SCRIPT = "checked by a script";

/** Each criterion of either rubric, and what became of it; `changes` also names what only scripts check. */
export function changeRowsOf(now: Shown, before: Shown): RubricRow[] {
	const { added = [], dropped = [], reworded = [] } = now.changes ?? {};
	const asked = (rubric: Shown, name: string) =>
		rubric.criteria.find((each) => each.name === name)?.asks;
	const kept = now.criteria
		.map(({ name }) => name)
		.filter((name) => !added.includes(name) && !reworded.includes(name));
	const rowsOf = (names: string[], what: RubricRow["what"]): RubricRow[] =>
		names.map((name) => ({
			name,
			what,
			...(what === "added" ? {} : { before: asked(before, name) ?? BY_SCRIPT }),
			...(what === "dropped" ? {} : { now: asked(now, name) ?? BY_SCRIPT }),
		}));
	return [
		...rowsOf(kept, "the same"),
		...rowsOf(reworded, "reworded"),
		...rowsOf(added, "added"),
		...rowsOf(dropped, "dropped"),
	];
}

function RubricSheet(props: { all: Shown[]; first: number }) {
	const { all } = props;
	const [at, setAt] = useState(props.first);
	const rubric = all[at];
	if (!rubric) return null;
	const before = all[at - 1];
	const nameOf = (index: number) =>
		all[index]?.n ? `rubric ${all[index]?.n}` : "proposed";
	return (
		<div
			className={before ? "cp-sheet wide" : "cp-sheet"}
			data-testid="rubric-sheet"
			data-component="experiment-rubric"
		>
			{all.length > 1 && (
				<nav>
					{all.map((each, index) => (
						<button
							type="button"
							key={each.at}
							className="dt-chip"
							aria-pressed={index === at}
							onClick={() => setAt(index)}
						>
							{nameOf(index)}
						</button>
					))}
				</nav>
			)}
			{before && <WhoseChange rubric={rubric} inForce={nameOf(at - 1)} />}
			<table className="cp-asks">
				{before && (
					<thead>
						<tr>
							<th />
							<th>{nameOf(at - 1)}</th>
							<th>{nameOf(at)}</th>
						</tr>
					</thead>
				)}
				<tbody>
					{before
						? changeRowsOf(rubric, before).map((row) => (
								<tr key={row.name} className={row.what.replace(" ", "-")}>
									<th>
										{row.name}
										<small>{row.what}</small>
									</th>
									<td>{row.what !== "the same" && row.before}</td>
									<td>{row.now}</td>
								</tr>
							))
						: rubric.criteria.map(({ name, asks }) => (
								<tr key={name}>
									<th>{name}</th>
									<td>{asks}</td>
								</tr>
							))}
				</tbody>
			</table>
			{before && (
				<p>
					Grades of two rubrics are never compared or averaged: what still
					matters is compared again under the new one.
				</p>
			)}
			<ScaleWords />
			{rubric.judge && <p>the judge's own instructions: {rubric.judge}</p>}
		</div>
	);
}

/** By a human, or proposed by the agent and agreed by a human; each in their own words. */
function WhoseChange(props: { rubric: Shown; inForce: string }) {
	const { n, why, humanWords, at } = props.rubric;
	return (
		<p data-testid="rubric-change">
			{why ? (
				<>
					proposed by agent: <q>{why}</q>{" "}
				</>
			) : (
				"changed by human"
			)}
			{why && n !== undefined && "agreed by human"}
			{humanWords && (
				<>
					: <q>{humanWords}</q>
				</>
			)}{" "}
			<Moment at={at} what={n === undefined ? "proposed" : "agreed"} />
			{n === undefined && (
				<>
					<br />
					Say yes or no to your agent in the chat. Until then {props.inForce}{" "}
					holds.
				</>
			)}
		</p>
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
