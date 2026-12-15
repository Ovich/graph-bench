// The words and marks every part of the comparisons is made of. A verdict is what a comparison found, a decision what was
// chosen: neither is ever drawn as the other.
import {
	type Comparison,
	type ComparisonNumbers,
	DECISION_WORDS,
	FINDING_WORDS,
	type GradeStep,
	NO_OTHER_JUDGE,
	recordedWords,
	signedGrade,
	type VersionDecision,
} from "@graph-bench/contracts";
import { percentOf } from "../../lib/amount-words";
import { Pulse } from "../../lib/pulse";
import { Moment } from "../idea-parts";
import { isBeingJudgedByHuman, judgingWords } from "./blind-judging";
import { BEING_JUDGED } from "./comparisons-reading";

export function VerdictWord(props: { comparison: Comparison }) {
	const { kind, numbers } = props.comparison;
	if (isBeingJudgedByHuman(props.comparison))
		return (
			<span className="cp-verdict running by-human">
				{judgingWords(props.comparison)}
			</span>
		);
	if (!numbers)
		return (
			<span className="cp-verdict running">
				<Pulse beat={1} /> {BEING_JUDGED}
			</span>
		);
	if (kind === "same")
		return <span className="cp-verdict look">self-agreement</span>;
	return (
		<span
			className={`cp-verdict ${kind === "look" ? "look" : numbers.verdict.replace(" ", "-")}`}
		>
			{kind === "look" && "pilot: "}
			{FINDING_WORDS[numbers.found]}
		</span>
	);
}

/** `41 W · 16 L · 6 T`. */
export const Picks = ({ pairs }: Pick<ComparisonNumbers, "pairs">) => (
	<span className="cp-picks">
		<b className="up">{pairs.won} W</b> · <b className="down">{pairs.lost} L</b>{" "}
		· <b>{pairs.tied} T</b>
	</span>
);

/** `compare:15`, which opens it. */
export const CompareLink = ({ n }: { n: number }) => (
	<a className="cp-link" href={`#${encodeURIComponent(`compare:${n}`)}`}>
		compare:{n}
	</a>
);

/** What the same two were found to be before this one; each opens. */
export function Earlier({ comparison }: { comparison: Comparison }) {
	const { earlier = [] } = comparison;
	if (earlier.length === 0) return null;
	return (
		<p className="quiet">
			{earlier.length === 1
				? "second comparison of these two; "
				: "compared before; "}
			{earlier.map(({ n, found }, index) => (
				<span key={n}>
					{index > 0 && ", "}
					<CompareLink n={n} /> was {FINDING_WORDS[found]}
				</span>
			))}
		</p>
	);
}

/** `+0.8`: how far it stands from what it was compared with; grey where that may be nothing, or the verdict is open. */
export const Delta = (props: {
	step?: GradeStep;
	verdict?: ComparisonNumbers["verdict"];
}) =>
	props.step ? (
		<span
			className={`cp-apart ${props.verdict === "not certain" ? "faint" : lookOf(props.step)}`}
		>
			{signedGrade(props.step.value)}
		</span>
	) : null;

const lookOf = (step: GradeStep) =>
	!step.clear ? "faint" : step.value > 0 ? "up" : "down";

/** The share of the picks on a line whose middle is even. */
export function ShareLine(props: { numbers: ComparisonNumbers }) {
	const { share, verdict } = props.numbers;
	return (
		<span
			className={`cp-share ${verdict.replace(" ", "-")}`}
			role="img"
			aria-label={`${percentOf(share.value)}, between ${percentOf(share.low)} and ${percentOf(share.high)}; even is 50%`}
		>
			<u
				style={{
					left: `${share.low * 100}%`,
					width: `${(share.high - share.low) * 100}%`,
				}}
			/>
			<b style={{ left: `${share.value * 100}%` }} />
		</span>
	);
}

const DONE = { keep: "kept", drop: "dropped", "go on": "continue" } as const;
/** `keep?` while it waits for the human. */
export const decidedWord = ({ kind, waits }: VersionDecision): string =>
	waits ? `${DECISION_WORDS[kind]}?` : DONE[kind];

/** What a decision rests on, as it is said after who took it. */
function basisWordsOf({ basis }: VersionDecision): string {
	switch (basis.on) {
		case "comparison":
			return `, on compare:${basis.n}: ${basis.look ? "pilot, " : ""}${FINDING_WORDS[basis.found]}`;
		case "script":
			return `, on a check: ${basis.check} ${basis.count} of ${basis.of}`;
		case "peer":
			return `, on ${basis.by}'s verdict`;
		case "no answer":
			return ", for every sample failed";
		case "human":
			return "";
		case "recorded":
			// another's marks stand beside the version; here only that there were none
			return basis.judged === NO_OTHER_JUDGE
				? `, ${recordedWords(basis.judged)}`
				: "";
	}
}

/** What was chosen, by whom, on what, and why in their words; or what waits for the human. */
export function Decided(props: {
	decision: VersionDecision;
	/** The comparison it is read under: named only where it rests on another, or goes against it. */
	under?: Comparison;
}) {
	const { decision } = props;
	const { kind, waits, humanWords } = decision;
	const { basis } = decision;
	// a human may keep what the judges could not tell apart: it must not look like a proof
	const isBare = basis.on === "comparison" && basis.found !== "better";
	const isSaid =
		basis.on !== "comparison" ||
		basis.n !== props.under?.n ||
		(kind === "keep" && isBare);
	return (
		<span className="cp-decided" data-testid="decision">
			<span>
				<em
					className={
						waits
							? "waits"
							: kind === "keep" && isBare
								? "keep bare"
								: cls(kind)
					}
				>
					{decidedWord(decision)}
				</em>{" "}
				{waits ? "human decides" : humanWords ? "by human" : "by agent"}
				{isSaid && basisWordsOf(decision)}{" "}
				<Moment at={decision.at} what="decided" />
			</span>
			<q>{humanWords ?? decision.words}</q>
		</span>
	);
}
const cls = (kind: string) => kind.replace(" ", "-");
