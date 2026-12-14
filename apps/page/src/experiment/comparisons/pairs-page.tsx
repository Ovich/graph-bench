// The pairs of a comparison, one at a time over the whole window: what was asked, what each version answered, who won and
// why, the lost ones first. A place of its own, `compare:<n>/<pair>`: two whole replies want the width.
import type {
	ComparedPair,
	Comparison,
	ComparisonDetail,
	ExperimentComparisons,
	PairResult,
} from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { percentOf } from "../../lib/amount-words";
import { isTextField } from "../../lib/text-field";
import { A_PAIR, VerdictWord } from "./comparison-words";
import { nameOf } from "./comparisons-reading";
import { PairJudgment, PairReplies, RESULTS } from "./pair";

export function PairsPage(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	detail: ComparisonDetail;
	pair: number;
	onPair: (pair: number | undefined) => void;
}) {
	const { held, comparison, detail, onPair } = props;
	const { pairs } = detail;
	const pair = pairs.find((each) => each.n === props.pair);
	// the pairs stepped through: those that ended as the one it opened on, or those of one case
	const [chosen, setAmong] = useState<
		{ result: PairResult } | { case: string }
	>({ result: pair?.result ?? "lost" });
	const isOf = (each: ComparedPair, of: typeof chosen) =>
		"case" in of ? each.case === of.case : each.result === of.result;
	// an address, or Back, may name one that is not among them: it is read among its own
	const among = pair && !isOf(pair, chosen) ? { result: pair.result } : chosen;
	const isAmong = (each: ComparedPair) => isOf(each, among);
	const shown = pairs.filter(isAmong);
	const at = shown.findIndex((each) => each.n === props.pair);
	const step = (by: number) => {
		const next = at < 0 ? undefined : shown[at + by];
		if (next) onPair(next.n);
	};
	const choose = (next: typeof among, first: ComparedPair | undefined) => {
		setAmong(next);
		if (first) onPair(first.n);
	};
	useKeys((key) => {
		if (key === "ArrowRight") step(1);
		else if (key === "ArrowLeft") step(-1);
		else if (key === "Escape") onPair(undefined);
		else return false;
		return true;
	});
	const cases = [...new Set(pairs.map((each) => each.case))];
	return (
		<div
			className="cp-pairs"
			role="dialog"
			aria-modal="true"
			aria-label="the pairs"
			data-testid="pairs-page"
			data-component="experiment-pairs"
		>
			<header>
				<button type="button" onClick={() => onPair(undefined)}>
					← back
				</button>
				<h2>
					{nameOf(held, comparison.a)} <small>against</small>{" "}
					{nameOf(held, comparison.b)}
					<br />
					<small>{A_PAIR}</small>
				</h2>
				<VerdictWord comparison={comparison} />
				{comparison.numbers && (
					<span>{percentOf(comparison.numbers.share.value)} of the picks</span>
				)}
			</header>
			<nav>
				<span>{pairs.length} pairs:</span>
				{RESULTS.map((result) => {
					const ended = pairs.filter((each) => each.result === result);
					return ended.length > 0 ? (
						<button
							type="button"
							key={result}
							className="dt-chip"
							aria-pressed={"result" in among && among.result === result}
							onClick={() => choose({ result }, ended[0])}
						>
							{ended.length} {result}
						</button>
					) : null;
				})}
				<select
					aria-label="one case"
					value={"case" in among ? among.case : ""}
					onChange={(event) => {
						const { value } = event.target;
						choose(
							{ case: value },
							pairs.find((each) => each.case === value),
						);
					}}
				>
					<option value="" disabled>
						one case
					</option>
					{cases.map((name) => (
						<option key={name}>{name}</option>
					))}
				</select>
				<span className="cp-grow" />
				<code>
					compare:{comparison.n}/{props.pair}
				</code>
				<span>
					{at + 1} of {shown.length}
				</span>
				<button
					type="button"
					aria-label="previous pair"
					disabled={at <= 0}
					onClick={() => step(-1)}
				>
					←
				</button>
				<button
					type="button"
					aria-label="next pair"
					disabled={at < 0 || at === shown.length - 1}
					onClick={() => step(1)}
				>
					→
				</button>
			</nav>
			{pair ? (
				<PairRead key={pair.n} {...props} pair={pair} />
			) : (
				<main>
					compare:{comparison.n} has no pair {props.pair}
				</main>
			)}
		</div>
	);
}

/** Keys of this page alone: the one under it has its own for the same. */
function useKeys(onKey: (key: string) => boolean) {
	const latest = useRef(onKey);
	latest.current = onKey;
	useEffect(() => {
		const listen = (event: KeyboardEvent) => {
			if (event.ctrlKey || event.metaKey || event.altKey) return;
			if (isTextField(event.target)) return;
			event.stopImmediatePropagation();
			if (event.target instanceof HTMLSelectElement && event.key !== "Escape")
				return;
			if (latest.current(event.key)) event.preventDefault();
		};
		window.addEventListener("keydown", listen, true);
		return () => window.removeEventListener("keydown", listen, true);
	}, []);
}

function PairRead(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	detail: ComparisonDetail;
	pair: ComparedPair;
}) {
	const { pair } = props;
	const facts = props.detail.facts[pair.case];
	const messages = facts?.messages ?? [];
	// the last words and the turn before them are read at once; what came earlier is the case's facts
	const earlier = messages.slice(0, -2);
	return (
		<main>
			<small>{pair.case}</small>
			<div className="cp-asked">
				{messages.length > 1 && (
					<p className="before">{messages.at(-2)?.text}</p>
				)}
				<p>{messages.at(-1)?.text}</p>
				{(earlier.length > 0 || facts?.source) && (
					<details>
						<summary>the facts of this case</summary>
						{facts?.source && <pre>{facts.source}</pre>}
						{earlier.map((message, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: messages keep their order.
							<p key={index}>
								<b>{message.role}</b> {message.text}
							</p>
						))}
					</details>
				)}
			</div>
			<PairJudgment {...props} />
			<PairReplies {...props} />
		</main>
	);
}
