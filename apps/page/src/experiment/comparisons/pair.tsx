// One judged pair as it is read, in the pane and over the whole window alike: why one was preferred, and the two replies
// beside each other, the one that won marked.
import type {
	CaseFacts,
	ComparedPair,
	Comparison,
	ExperimentComparisons,
	PairResult,
} from "@graph-bench/contracts";
import { type ReactNode, useState } from "react";
import { labOfVariant } from "../idea-pane";
import { CallLine } from "./calls";
import { CaseAsked } from "./case-asked";
import { nameOf } from "./comparisons-reading";
import { numberOf, VersionNumber } from "./version-name";

/** In the order they come first: what the new version lost is what there is to learn. */
export const RESULTS: PairResult[] = ["lost", "won", "tied", "no pick"];

/** A few lines, and a press that gives the rest. */
export function Block(props: {
	className: string;
	lines: ReactNode;
	children: ReactNode;
}) {
	const [open, setOpen] = useState(false);
	return (
		<div className={`cp-block ${props.className}`}>
			<button
				type="button"
				className="cp-lines"
				aria-expanded={open}
				onClick={() => setOpen(!open)}
			>
				{props.lines}
				<i aria-hidden="true">{open ? "▾" : "▸"}</i>
			</button>
			{open && <div className="cp-whole">{props.children}</div>}
		</div>
	);
}

/** Each criterion's two grades on one pair, the higher one marked, under the two versions' names. */
export function PairGrades(props: {
	pair: ComparedPair;
	names: { a: string; b: string };
}) {
	const { a, b } = props.pair;
	if (!a.grades || !b.grades) return null;
	const mark = (own: number, other: number | undefined) =>
		other !== undefined && own > other ? "up" : undefined;
	return (
		<table className="cp-grades" data-testid="pair-grades">
			<thead>
				<tr>
					<th>by criterion</th>
					<td>{props.names.a}</td>
					<td>{props.names.b}</td>
				</tr>
			</thead>
			<tbody>
				{Object.entries(a.grades).map(([name, grade]) => (
					<tr key={name}>
						<th>{name}</th>
						<td className={mark(grade, b.grades?.[name])}>{grade}</td>
						<td
							className={
								b.grades?.[name] === undefined
									? undefined
									: mark(b.grades[name], grade)
							}
						>
							{b.grades?.[name]}
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

/** What a criterion's own judge flagged in each reply: the words, and why; nothing where it flagged none. */
export function PairFlags(props: {
	pair: ComparedPair;
	names: { a: string; b: string };
}) {
	const sides = (["a", "b"] as const).filter(
		(side) => props.pair[side].flags?.length,
	);
	if (!sides.length) return null;
	return (
		<div className="cp-flags" data-testid="pair-flags">
			{sides.map((side) => (
				<div key={side}>
					<h5>flagged in {props.names[side]}</h5>
					<ul>
						{props.pair[side].flags?.map((flag) => (
							<li key={`${flag.criterion} ${flag.text}`}>
								<span className="cp-flag-of">{flag.criterion}</span>
								<q>{flag.text}</q>{" "}
								<span className="cp-flag-why">{flag.why}</span>
							</li>
						))}
					</ul>
				</div>
			))}
		</div>
	);
}

/** The judge's sentence; pressed, what was asked and what the judge was shown. */
export function PairJudgment(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	pair: ComparedPair;
	facts: CaseFacts | undefined;
}) {
	const { pair } = props;
	const pickOf = (result: PairResult | undefined) =>
		result === "tied"
			? "no difference"
			: result === "no pick"
				? result
				: nameOf(props.held, props.comparison[result === "won" ? "a" : "b"]);
	// the judge reads the two blind as 1 and 2, the first the one it was shown first: said as their versions
	const shown = [pair.first, pair.first === "a" ? "b" : "a"] as const;
	const whyOf = (why: string) =>
		why.replace(
			/(^|; )([12]):/g,
			(_, before: string, at: string) =>
				`${before}${numberOf(props.held, props.comparison[shown[Number(at) - 1] ?? "a"])}:`,
		);
	const undecided = pair.result === "tied" || pair.result === "no pick";
	return (
		<>
			<Block
				className="one"
				lines={
					<>
						<span className="cp-line">
							{pair.calibration ? (
								<span>the judge: {pickOf(pair.result)}</span>
							) : (
								undecided && <b>{pickOf(pair.result)}</b>
							)}
							{pair.why && <q>{whyOf(pair.why)}</q>}
						</span>
						{pair.calibration && (
							<span className="cp-line" data-testid="calibration-pick">
								<span>your pick: {pickOf(pair.calibration.result)}</span>
								{pair.calibration.why && <q>{pair.calibration.why}</q>}
							</span>
						)}
					</>
				}
			>
				<CaseAsked facts={props.facts} />
				<p>
					the judge was shown “
					{nameOf(props.held, props.comparison[pair.first])}” first;{" "}
					{pair.a.words} words against {pair.b.words}
				</p>
			</Block>
			<PairGrades
				pair={pair}
				names={{
					a: numberOf(props.held, props.comparison.a),
					b: numberOf(props.held, props.comparison.b),
				}}
			/>
			<PairFlags
				pair={pair}
				names={{
					a: numberOf(props.held, props.comparison.a),
					b: numberOf(props.held, props.comparison.b),
				}}
			/>
		</>
	);
}

/** The case a pair is of, and its lab: both as its version has them. */
export function PairCase({ pair }: { pair: ComparedPair }) {
	const lab = labOfVariant(/^v:([^/]+)/.exec(pair.a.address)?.[1] ?? "");
	return (
		<>
			{pair.case} {lab !== pair.case && <small>{lab}</small>}
		</>
	);
}

export function PairReplies(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	pair: ComparedPair;
}) {
	const { pair } = props;
	return (
		<div className="cp-two">
			{(["a", "b"] as const).map((side) => {
				const won = pair.result === (side === "a" ? "won" : "lost");
				const lost = pair.result === (side === "a" ? "lost" : "won");
				const { text, raw, grade, translation } = pair[side];
				return (
					<section key={side} className={won ? "is-won" : ""}>
						<h5>
							<span>
								<VersionNumber held={props.held} of={props.comparison[side]} />
								{side === "a" && <small className="cp-new"> new</small>}
							</span>{" "}
							{/* real spaces between the parts: copy and screen readers read words, not "v9newwon8.5" */}
							{won && <em>won</em>}
							{lost && <em className="is-lost">lost</em>} <b>{grade}</b>
						</h5>
						<CallLine reply={pair[side]} />
						<div>{text}</div>
						{translation && <div className="cp-translated">{translation}</div>}
						{raw !== undefined && (
							<details>
								<summary>as the API gave it</summary>
								<pre>{raw}</pre>
							</details>
						)}
					</section>
				);
			})}
		</div>
	);
}
