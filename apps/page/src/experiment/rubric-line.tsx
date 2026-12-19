// What the comparisons under it were judged on, as their heading (the tag's rubric-line): its number, since when, what
// changed by name and who agreed; unfolded, the rubric itself. One the agent proposes stands apart, above them all, set
// against the one in force.
import {
	changesTextOf,
	type HeldRubric,
	type RubricChange,
	rubricAskedBy,
} from "@graph-bench/contracts";
import { useState } from "react";
import { clockOf, dayOf } from "./overview-figures";
import { CriterionLine, RubricTable, readsSeveral } from "./rubric-table";
import { Tag } from "./verdict-parts";

/** One side of a change: the criterion as that rubric words it; the judge's brief, which is no criterion, as it is. */
function wordsOf(
	{ name }: RubricChange,
	text: string,
	held: HeldRubric | undefined,
	other: HeldRubric | undefined,
) {
	const [criterion, than] = [held, other].map((rubric) =>
		rubric?.criteria.find((each) => each.name === name),
	);
	if (!criterion) return text;
	const all = [...(held?.criteria ?? []), ...(other?.criteria ?? [])];
	return (
		<CriterionLine
			criterion={criterion}
			than={than}
			isSeveral={readsSeveral(all)}
		/>
	);
}

/** What a rubric not in force would change, criterion by criterion: as the one before says it, then as it does. */
const ChangeList = (props: { rubric: HeldRubric; before?: HeldRubric }) => (
	<dl>
		{props.rubric.changes.map((change) => (
			<div key={change.name}>
				<dt>
					{change.name} <span className="faint">{change.what}</span>
				</dt>
				{change.before && (
					<dd className="faint">
						{wordsOf(change, change.before, props.before, props.rubric)}
					</dd>
				)}
				{change.now && (
					<dd>{wordsOf(change, change.now, props.rubric, props.before)}</dd>
				)}
			</div>
		))}
	</dl>
);

export function RubricLine(props: {
	rubric: HeldRubric;
	/** The one in force, beside one proposed. */
	before?: HeldRubric;
	/** Those the person turned down while it held: told only once unfolded. */
	turnedDown?: HeldRubric[];
	isOpen?: boolean;
}) {
	const { rubric, before } = props;
	const [isOpen, setOpen] = useState(props.isOpen ?? false);
	const { n, at, why, words, changes, criteria } = rubric;
	return (
		<section data-component="RubricLine" data-testid={`rubric-line-${n}`}>
			<button
				type="button"
				className={`xo-more xo-rubric${words ? "" : " xo-proposed"}`}
				aria-expanded={isOpen}
				onClick={() => setOpen(!isOpen)}
			>
				<span aria-hidden>{isOpen ? "▾" : "▸"}</span>
				<b>rubric {n}</b>
				{words ? (
					<span className="faint">
						from {dayOf(at)}, {clockOf(at)}
					</span>
				) : (
					<Tag tone="wait">proposed</Tag>
				)}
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
						<ChangeList rubric={rubric} before={before} />
					)}
					{props.turnedDown?.map((each) => (
						<div key={each.at} className="xo-no" data-testid="turned-down">
							<Tag>turned down</Tag>{" "}
							<span className="faint">
								{dayOf(each.at)}, {clockOf(each.at)}
							</span>{" "}
							<q>{each.words}</q>
							{each.why && <p className="soft">{each.why}</p>}
							<ChangeList rubric={each} before={rubric} />
						</div>
					))}
				</div>
			)}
		</section>
	);
}
