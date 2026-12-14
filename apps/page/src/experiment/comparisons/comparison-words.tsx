// The words and marks every part of the comparisons is made of. A verdict is what a comparison found, a decision what was
// chosen: neither is ever drawn as the other.
import {
	type Comparison,
	type ComparisonNumbers,
	type ExperimentComparisons,
	type GradeStep,
	NO_OTHER_JUDGE,
	signedGrade,
	type VersionDecision,
} from "@graph-bench/contracts";
import { percentOf } from "../../lib/amount-words";
import { Pulse } from "../../lib/pulse";
import { Moment } from "../idea-parts";
import { isBeingJudgedByHuman, leftToJudge } from "./blind-judging";
import {
	BEING_JUDGED,
	isKeptUncertain,
	judgesOf,
	progressOf,
} from "./comparisons-reading";

export const A_PAIR =
	"a pair: one answer of each version to the same case, each answer used once";

/** What the share of a look says: which way, and no more. */
const leaningOf = (share: number) =>
	share > 0.5 ? "better" : share < 0.5 ? "worse" : "nowhere";

export function VerdictWord(props: { comparison: Comparison }) {
	const { kind, numbers } = props.comparison;
	if (isBeingJudgedByHuman(props.comparison))
		return (
			<span className="cp-verdict running by-human">
				you are judging, {leftToJudge(props.comparison)} left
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
		return (
			<span className="cp-verdict look">
				a look: leans {leaningOf(numbers.share.value)}
			</span>
		);
	return (
		<span className={`cp-verdict ${numbers.verdict.replace(" ", "-")}`}>
			{numbers.verdict}
		</span>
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

/** Each criterion's own difference. */
export const CriterionSteps = (props: { numbers: ComparisonNumbers }) =>
	props.numbers.criteria.map((step) => (
		<span key={step.name}>
			{step.name}{" "}
			<b className={lookOf(step)}>
				{!step.clear && "≈ "}
				{signedGrade(step.value)}
			</b>
		</span>
	));

/** The verdict, the difference, who judged, and the criteria that are clear by themselves where the verdict is not. */
export function Found(props: { comparison: Comparison }) {
	const { kind, numbers } = props.comparison;
	return (
		<span className="cp-found">
			<VerdictWord comparison={props.comparison} />{" "}
			{kind !== "same" && <Apart step={numbers?.grades} />}
			<small className="cp-judged">
				{numbers ? judgesOf(props.comparison) : progressOf(props.comparison)}
				{numbers && props.comparison.fresh && ", fresh answers"}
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

/** Each criterion with what it asks, its difference, where that may lie, and the two grades it was read from. */
export function GradeTable(props: {
	numbers: ComparisonNumbers;
	asksOf: (criterion: string) => string | undefined;
}) {
	const { grades, criteria } = props.numbers;
	const row = (name: string, step: GradeStep, asks?: string) => (
		<tr key={name}>
			<th>
				{name}
				{asks && <small>{asks}</small>}
			</th>
			<td className={lookOf(step)}>
				{!step.clear && "≈ "}
				{signedGrade(step.value)}
				<small>
					{signedGrade(step.low)} to {signedGrade(step.high)}
				</small>
			</td>
			<td>{step.a.toFixed(1)}</td>
			<td>{step.b.toFixed(1)}</td>
		</tr>
	);
	return (
		<table className="cp-grades">
			<tbody>
				{grades && row("grade", grades)}
				{criteria.map((step) => row(step.name, step, props.asksOf(step.name)))}
			</tbody>
		</table>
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
			return basis.look ? ", on the look" : ", on the comparison";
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
	held: ExperimentComparisons;
	decision: VersionDecision;
	/** Said where no line of a list says it. */
	dated?: boolean;
}) {
	const { decision } = props;
	const { kind, waits, humanWords } = decision;
	const bare = isKeptUncertain(props.held, decision);
	return (
		<span className="cp-decided" data-testid="decision">
			<span>
				<em className={waits ? "waits" : bare ? "keep bare" : cls(kind)}>
					{waits ? ASKED[kind] : DONE[kind]}
					{bare && ", not certain"}
				</em>{" "}
				{waits
					? "human decides"
					: `${humanWords ? "by human" : "by the agent"}${basisWordsOf(decision)}`}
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
