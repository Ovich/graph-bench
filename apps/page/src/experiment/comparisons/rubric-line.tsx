// What a grade is given on, as a line of the list: it stands under the comparisons it judged, and unfolds under itself. A
// rubric changes only by a human, or proposed by the agent and agreed by a human. Unfolded, first what changed.

import type {
	ExperimentComparisons,
	Rubric,
	Trust,
	TrustFigures,
} from "@graph-bench/contracts";
import { createContext, useContext } from "react";
import { Waits } from "../../lib/pulse";
import { Moment } from "../idea-parts";
import { RubricTable, rubricCount } from "../rubric-table";
import type { ComparisonRow } from "./comparisons-reading";
import { trustOf } from "./criterion-evidence";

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
	held: Pick<ExperimentComparisons, "rubrics"> & {
		comparisons?: ExperimentComparisons["comparisons"];
		calibration?: ExperimentComparisons["calibration"];
	};
	rubric: Shown;
	isOpen: boolean;
	onToggle: () => void;
}) {
	const { rubric, isOpen } = props;
	// an agreed rubric stands alone; only a proposal waiting for the yes is set against the one in force
	const before = rubric.n ? undefined : props.held.rubrics.at(-1);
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
				<b>
					{rubric.n ? nameOf(rubric) : `${nameOf(before)} · change proposed`}
				</b>
				{rubric.n !== undefined && <span>{rubricCount(rubric)}</span>}
				{rubric.n !== undefined && rubric.n > 1 && (
					<span>{rubric.why ? "agent, agreed by human" : "human"}</span>
				)}
			</button>
			{isOpen && (
				<Opened
					rubric={rubric}
					before={before}
					trust={trustUnder(props.held.comparisons, rubric.n)}
					// the calibration's figures are of the rubric in force only
					figures={
						rubric.n !== undefined && rubric.n === props.held.rubrics.at(-1)?.n
							? props.held.calibration?.agreement
							: undefined
					}
				/>
			)}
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

/** Each criterion's trust, from the newest comparison judged under this rubric that carries evidence. */
const trustUnder = (
	comparisons: ExperimentComparisons["comparisons"] = [],
	n?: number,
) =>
	trustOf(
		comparisons.findLast(
			(each) => each.rubric === n && each.numbers?.evidence.length,
		)?.numbers?.evidence,
	);

function Opened({
	rubric,
	before,
	trust,
	figures,
}: {
	rubric: Shown;
	before?: Shown;
	trust?: Record<string, Trust>;
	figures?: Record<string, TrustFigures>;
}) {
	const judgeText = useContext(JudgeTexts)(rubric.n);
	const rows: RubricRow[] = before
		? changeRowsOf(rubric, before).filter((row) => row.what !== "the same")
		: [];
	return (
		<div className="cp-rubric">
			<WhoseChange rubric={rubric} before={before} />
			{before && rows.length > 0 && (
				<table className="cp-asks">
					<thead>
						<tr>
							<th />
							<th>{nameOf(before)}</th>
							<th>{nameOf(rubric)}</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => (
							<tr key={row.name} className={row.what.replace(" ", "-")}>
								<th>
									{row.name}
									<small>{row.what}</small>
								</th>
								<td>
									{row.what === "reworded" && row.before && row.now ? (
										<Marked text={row.before} other={row.now} kind="was" />
									) : (
										row.what !== "the same" && row.before
									)}
								</td>
								<td>
									{row.what === "reworded" && row.before && row.now ? (
										<Marked text={row.now} other={row.before} kind="now" />
									) : (
										row.now
									)}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
			{rubric.n === undefined ? (
				<details className="cp-whole">
					<summary>the proposed rubric whole</summary>
					<WholeTable
						rubric={rubric}
						trust={trust}
						figures={figures}
						judgeText={judgeText}
					/>
				</details>
			) : (
				<WholeTable
					rubric={rubric}
					trust={trust}
					figures={figures}
					judgeText={judgeText}
				/>
			)}
		</div>
	);
}

function WholeTable({
	rubric,
	trust,
	figures,
	judgeText,
}: {
	rubric: Shown;
	trust?: Record<string, Trust>;
	figures?: Record<string, TrustFigures>;
	judgeText?: string;
}) {
	return (
		<RubricTable
			criteria={rubric.criteria}
			checks={rubric.checks ?? []}
			trust={trust}
			figures={figures}
			{...(rubric.judge
				? {
						judge: {
							name: rubric.judge,
							...(judgeText ? { text: judgeText } : {}),
						},
					}
				: {})}
		/>
	);
}

/** By a human, or proposed by the agent and agreed by a human; each in their own words. Once agreed, the agent's words
 * fold behind who agreed it (criterion-verdicts#D7): no fixed text above the table. */
function WhoseChange(props: { rubric: Shown; before?: Shown }) {
	const { n, why, humanWords, at } = props.rubric;
	if (why)
		return (
			<details className="cp-whose" data-testid="rubric-change">
				<summary>
					the agent's why{" "}
					<Moment at={at} what={n === undefined ? "proposed" : "agreed"} />
				</summary>
				<p>
					proposed by agent: <q>{why}</q>
					{humanWords && (
						<>
							{" "}
							· agreed by human: <q>{humanWords}</q>
						</>
					)}
				</p>
			</details>
		);
	return (
		<p data-testid="rubric-change">
			{why ? (
				<>
					proposed by agent: <q>{why}</q>{" "}
				</>
			) : (
				`${props.before ? "changed" : "agreed"} by human`
			)}
			{humanWords && (
				<>
					: <q>{humanWords}</q>
				</>
			)}{" "}
			<span
				title={
					n === undefined
						? `say yes or no to your agent in the chat; until then ${nameOf(props.before)} holds`
						: undefined
				}
			>
				<Moment at={at} what={n === undefined ? "proposed" : "agreed"} />
			</span>
		</p>
	);
}

/** A criterion's words, those the other side lacks marked: what the proposal would change, at a glance. */
function Marked(props: { text: string; other: string; kind: "was" | "now" }) {
	const theirs = new Set(
		props.other.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [],
	);
	return (
		<>
			{props.text.split(/(\s+)/).map((part, at) => {
				const word = part.toLowerCase().match(/[\p{L}\p{N}']+/u)?.[0];
				return word && !theirs.has(word) ? (
					// biome-ignore lint/suspicious/noArrayIndexKey: the words keep their order.
					<mark key={at} className={`cp-mark ${props.kind}`}>
						{part}
					</mark>
				) : (
					part
				);
			})}
		</>
	);
}
