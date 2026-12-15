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
import { isTextField } from "../../lib/text-field";
import { sawPair } from "./blind-judging";
import { CaseAsked } from "./case-asked";
import { A_PAIR, VerdictWord } from "./comparison-words";
import { JudgingWarning } from "./judging-warning";
import { PairCase, PairJudgment, PairReplies, RESULTS } from "./pair";
import { VersionName } from "./version-name";
import { LeftOut, Picks } from "./what-it-found";

const HUMAN_DIFFERS = "human differs";
/** How the judges' pick ended, or where the human picked otherwise. */
type PairGroup = PairResult | typeof HUMAN_DIFFERS;
const isInGroup = ({ result, human }: ComparedPair, group: PairGroup) =>
	group === HUMAN_DIFFERS
		? human !== undefined && human.result !== result
		: result === group;

export function PairsPage(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
	detail: ComparisonDetail;
	pair: number;
	onPair: (pair: number | undefined) => void;
	onJudge: () => void;
}) {
	const { held, comparison, detail, onPair } = props;
	const { pairs } = detail;
	const pair = pairs.find((each) => each.n === props.pair);
	// the pairs stepped through: those that ended as the one it opened on, or those of one case
	const [chosen, setAmong] = useState<{ group: PairGroup } | { case: string }>({
		group: pair?.result ?? "lost",
	});
	const isOf = (each: ComparedPair, of: typeof chosen) =>
		"case" in of ? each.case === of.case : isInGroup(each, of.group);
	// an address, or Back, may name one that is not among them: it is read among its own
	const among = pair && !isOf(pair, chosen) ? { group: pair.result } : chosen;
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
					<VersionName held={held} of={comparison.a} /> <small>against</small>{" "}
					<VersionName held={held} of={comparison.b} />
					<br />
					<small>{A_PAIR}</small>
				</h2>
				<VerdictWord comparison={comparison} />
				{comparison.numbers && (
					<Picks comparison={comparison} numbers={comparison.numbers} />
				)}
				<LeftOut leftOut={comparison.leftOut} />
				{comparison.human?.found && (
					<span data-testid="human-said">
						you: {comparison.human.found.a} for it, {comparison.human.found.b}{" "}
						for the other, {comparison.human.found.ties} no difference; as the
						judges on {comparison.human.found.asJudges.count} of{" "}
						{comparison.human.found.asJudges.of}
					</span>
				)}
				<span className="cp-grow" />
				{!comparison.human && (
					<button type="button" onClick={props.onJudge}>
						judge blind
					</button>
				)}
			</header>
			<nav>
				<span>{pairs.length} pairs:</span>
				{([...RESULTS, HUMAN_DIFFERS] as const).map((group) => {
					const held = pairs.filter((each) => isInGroup(each, group));
					return held.length > 0 ? (
						<button
							type="button"
							key={group}
							className="dt-chip"
							aria-pressed={"group" in among && among.group === group}
							onClick={() => choose({ group }, held[0])}
						>
							{held.length} {group}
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
			<JudgingWarning held={held} versions={[comparison.a, comparison.b]} />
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
	const { pair, comparison } = props;
	useEffect(() => sawPair(comparison.n, pair.n), [comparison.n, pair.n]);
	// the keys that scroll go to what has the focus
	const reading = useRef<HTMLElement>(null);
	useEffect(() => reading.current?.focus(), []);
	return (
		<main ref={reading} tabIndex={-1}>
			<small>
				<PairCase pair={pair} />
			</small>
			<CaseAsked facts={props.detail.facts[pair.case]} />
			<PairJudgment {...props} />
			<PairReplies {...props} />
		</main>
	);
}
