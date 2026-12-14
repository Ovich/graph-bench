// The words and marks every part of the comparisons is made of. A verdict is what a comparison found, a decision what was
// chosen: neither is ever drawn as the other.
import {
	type Comparison,
	type ComparisonNumbers,
	type GradeStep,
	NO_OTHER_JUDGE,
	signedGrade,
	type VersionDecision,
} from "@graph-bench/contracts";
import { percentOf } from "../../lib/amount-words";
import { Pulse } from "../../lib/pulse";
import { Moment } from "../idea-parts";
import { isBeingJudgedByHuman, judgingWords } from "./blind-judging";
import {
	BEING_JUDGED,
	judgesOf,
	judgesWordOf,
	progressOf,
} from "./comparisons-reading";

export const A_PAIR =
	"a pair: one answer of each version to the same case, each answer used once";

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
		return (
			<span className="cp-verdict look">
				same pick on{" "}
				{numbers.ordersAgree &&
					percentOf(numbers.ordersAgree.count / numbers.ordersAgree.of)}
			</span>
		);
	if (kind === "look")
		return <span className="cp-verdict look">a look: {numbers.found}</span>;
	return (
		<span className={`cp-verdict ${numbers.verdict.replace(" ", "-")}`}>
			{numbers.verdict}
		</span>
	);
}

/** What the same two were found to be before this one; each opens. */
export function Earlier({ comparison }: { comparison: Comparison }) {
	const { earlier = [] } = comparison;
	if (earlier.length === 0) return null;
	return (
		<p className="quiet">
			{earlier.length === 1
				? "Second comparison of these two; "
				: "Compared before; "}
			{earlier.map(({ n, found }, index) => (
				<span key={n}>
					{index > 0 && ", "}
					<a href={`#${encodeURIComponent(`compare:${n}`)}`}>compare:{n}</a> was{" "}
					{found}
				</span>
			))}
			.
		</p>
	);
}

/** How far it stands from what it was compared with, behind ≈ where that may be nothing. */
export const Apart = (props: { step?: GradeStep }) =>
	props.step ? (
		<span className={props.step.clear ? "cp-apart clear" : "cp-apart"}>
			{!props.step.clear && "≈ "}
			{signedGrade(props.step.value)}
		</span>
	) : null;

const lookOf = (step: GradeStep) =>
	!step.clear ? "faint" : step.value > 0 ? "up" : "down";

/** The verdict, the difference, who judged, and the criteria that are clear by themselves where the verdict is not. */
export function Found(props: { comparison: Comparison }) {
	const { kind, numbers } = props.comparison;
	return (
		<span className="cp-found">
			<VerdictWord comparison={props.comparison} />{" "}
			{kind !== "same" && <Apart step={numbers?.grades} />}
			<small
				className="cp-judged"
				title={`${judgesOf(props.comparison)}${props.comparison.fresh ? ", new answers" : ""}`}
			>
				{numbers
					? judgesWordOf(props.comparison)
					: progressOf(props.comparison)}
			</small>
			{kind === "full" &&
				numbers?.verdict === "not certain" &&
				numbers.criteria
					.filter((step) => step.clear)
					.map((step) => (
						<small key={step.name} className={lookOf(step)}>
							{step.name} {signedGrade(step.value)}
						</small>
					))}
		</span>
	);
}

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

const DONE = {
	keep: "kept",
	drop: "dropped",
	"go on": "go on",
} as const;
const ASKED = {
	keep: "keep it?",
	drop: "drop it?",
	"go on": "go on?",
} as const;

/** What a decision rests on, as it is said after who took it. */
function basisWordsOf({ basis }: VersionDecision): string {
	switch (basis.on) {
		case "comparison":
			return basis.look
				? ", on a look"
				: `, on a comparison that was ${basis.found}`;
		case "script":
			return `, on a script's count: ${basis.check} ${basis.count} of ${basis.of}`;
		case "peer":
			return `, on ${basis.by}'s verdict`;
		case "no answer":
			return ", for it never answered";
		case "human":
			return "";
		case "recorded":
			// another's marks stand beside the version; here only that there were none
			return basis.judged === NO_OTHER_JUDGE ? `, ${basis.judged}` : "";
	}
}

/** What was chosen, by whom, on what, and why in their words; or what waits for the human. */
export function Decided(props: {
	decision: VersionDecision;
	/** Said where no line of a list says it. */
	dated?: boolean;
}) {
	const { decision } = props;
	const { kind, waits, humanWords } = decision;
	const { basis } = decision;
	// a human may keep what the judges could not tell apart: it must not look like a proof
	const isBare = basis.on === "comparison" && basis.found !== "better";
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
					{waits ? ASKED[kind] : DONE[kind]}
				</em>{" "}
				{waits ? "human decides" : humanWords ? "by human" : "by the agent"}
				{basisWordsOf(decision)}
				{props.dated && (
					<>
						{" "}
						<Moment at={decision.at} what="decided" />
					</>
				)}
			</span>
			<q>{humanWords ?? decision.words}</q>
		</span>
	);
}
const cls = (kind: string) => kind.replace(" ", "-");
