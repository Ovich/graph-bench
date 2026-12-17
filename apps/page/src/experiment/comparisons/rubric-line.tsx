// What a grade is given on, as a line of the list: it stands under the comparisons it judged, and unfolds under itself. A
// rubric changes only by a human, or proposed by the agent and agreed by a human. Unfolded, first what changed.
import {
	type ExperimentComparisons,
	GRADE_SCALE,
	type Rubric,
} from "@graph-bench/contracts";
import { createContext, useContext, useState } from "react";
import { countOf } from "../../lib/amount-words";
import { Waits } from "../../lib/pulse";
import { Moment } from "../idea-parts";
import type { ComparisonRow } from "./comparisons-reading";

/** Its `n`, or the one that waits for the human. */
export type RubricKey = number | "proposed";
export type Unfolded = Partial<Record<RubricKey, boolean>>;
const nameOf = (rubric: Shown | undefined) =>
	rubric?.n ? `rubric ${rubric.n}` : "proposed";

/** A rubric agreed, or one that waits for the human's yes. */
type Shown = Omit<Rubric, "n"> & { n?: number };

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

/** The rubrics that stand over each row, and last those under all: each under the comparisons it judged, the first at the end. */
export function rubricsOver(
	{ rubrics }: Pick<ExperimentComparisons, "rubrics">,
	rows: Pick<ComparisonRow, "comparison">[],
): Rubric[][] {
	const left = [...rubrics].reverse();
	const judgedBefore = (n: number) =>
		left.splice(
			0,
			left.findIndex((rubric) => rubric.n <= n),
		);
	return [
		...rows.map(({ comparison }) =>
			// an imported one was judged before the bench held a rubric: one agreed later stands above it (I16)
			comparison
				? judgedBefore(comparison.imported ? 0 : comparison.rubric)
				: [],
		),
		left,
	];
}

const Opens = createContext<(key?: RubricKey) => void>(() => undefined);
export const OpensRubric = Opens.Provider;
/** Its line in the list, unfolded and in view; with none named, that of the one in force. */
export const useOpenRubric = () => useContext(Opens);

export function RubricLine(props: {
	held: Pick<ExperimentComparisons, "rubrics">;
	rubric: Shown;
	isOpen: boolean;
	onToggle: () => void;
}) {
	const { rubric, isOpen } = props;
	const before = rubric.n
		? props.held.rubrics.find((each) => each.n === (rubric.n ?? 0) - 1)
		: props.held.rubrics.at(-1);
	return (
		<section
			data-rubric={rubric.n ?? "proposed"}
			data-testid="rubric-line"
			data-component="experiment-rubric"
		>
			<button
				type="button"
				className="day-line rubric"
				aria-expanded={isOpen}
				onClick={props.onToggle}
			>
				<i aria-hidden="true">{isOpen ? "▾" : "▸"}</i>
				{!rubric.n && <Waits />}
				<b>{rubric.n ? nameOf(rubric) : "human needed: change the rubric?"}</b>
				{before ? (
					<RubricChanges rubric={rubric} />
				) : (
					<span>
						{countOf(rubric.criteria.length, "criterion", "criteria")}
					</span>
				)}
				{before && rubric.n && (
					<span>{rubric.why ? "agent, agreed by human" : "human"}</span>
				)}
			</button>
			{isOpen && <Opened rubric={rubric} before={before} />}
		</section>
	);
}

/** In short: the names alone. */
export const RubricChanges = ({ rubric }: { rubric: Shown }) => (
	<>
		{rubric.changes?.reworded.map((name) => (
			<span key={name}>reworded: {name}</span>
		))}
		{rubric.changes?.added.map((name) => (
			<span key={name} className="better">
				+ {name}
			</span>
		))}
		{rubric.changes?.dropped.map((name) => (
			<span key={name} className="worse">
				− {name}
			</span>
		))}
		{rubric.changes?.regraded?.map((words) => (
			<span key={words}>{words}</span>
		))}
		{rubric.judgeWords?.includes("changed") && (
			<span title={rubric.judgeWords}>
				judge: {rubric.judgeWords.split(", ")[0]}, changed
			</span>
		)}
	</>
);

/** The judge's own instructions of a rubric, whole, as the mandate holds them; none, the proposed one's. */
const JudgeTexts = createContext<(n?: number) => string | undefined>(
	() => undefined,
);
export const OpensJudgeTexts = JudgeTexts.Provider;

function Opened({ rubric, before }: { rubric: Shown; before?: Shown }) {
	const [all, setAll] = useState(false);
	const judgeText = useContext(JudgeTexts)(rubric.n);
	const rows: RubricRow[] = before
		? changeRowsOf(rubric, before).filter(
				(row) => all || row.what !== "the same",
			)
		: rubric.criteria.map(({ name, asks }) => ({
				name,
				what: "added",
				now: asks,
			}));
	return (
		<div className="cp-rubric">
			<WhoseChange rubric={rubric} before={before} />
			<table className={before ? "cp-asks" : "cp-asks first"}>
				{before && (
					<thead>
						<tr>
							<th />
							<th>{nameOf(before)}</th>
							<th>{nameOf(rubric)}</th>
						</tr>
					</thead>
				)}
				<tbody>
					{rows.map((row) => (
						<tr key={row.name} className={row.what.replace(" ", "-")}>
							<th>
								{row.name}
								{rubric.criteria.find((each) => each.name === row.name)
									?.gate && <span className="gate-chip">gate</span>}
								{before && <small>{row.what}</small>}
							</th>
							{before && <td>{row.what !== "the same" && row.before}</td>}
							<td>{row.now}</td>
						</tr>
					))}
				</tbody>
			</table>
			{rubric.judgeWords &&
				rubric.judgeWords !== "none" &&
				(judgeText ? (
					<details className="cp-judge-text">
						<summary>judge: {rubric.judgeWords}</summary>
						<pre>{judgeText}</pre>
					</details>
				) : (
					<p>judge: {rubric.judgeWords}</p>
				))}
			{!!rubric.changes?.regraded?.length && (
				<p className="cp-regraded">{rubric.changes.regraded.join(" · ")}</p>
			)}
			{all ? (
				<ScaleWords />
			) : (
				<button type="button" className="cp-link" onClick={() => setAll(true)}>
					{before ? "all criteria, and the scale" : "the scale"}
				</button>
			)}
		</div>
	);
}

/** By a human, or proposed by the agent and agreed by a human; each in their own words. */
function WhoseChange(props: { rubric: Shown; before?: Shown }) {
	const { n, why, humanWords, at } = props.rubric;
	return (
		<p data-testid="rubric-change">
			{why ? (
				<>
					proposed by agent: <q>{why}</q>{" "}
				</>
			) : (
				`${props.before ? "changed" : "agreed"} by human`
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
					Say yes or no to your agent in the chat. Until then{" "}
					{nameOf(props.before)} holds.
				</>
			)}
		</p>
	);
}

/** What the numbers from 1 to 10 mean, to the judges and here. */
const ScaleWords = () => (
	<dl className="cp-scale">
		{GRADE_SCALE.map(([grade, words]) => (
			<div key={grade}>
				<dt>{grade}</dt>
				<dd>{words}</dd>
			</div>
		))}
	</dl>
);
