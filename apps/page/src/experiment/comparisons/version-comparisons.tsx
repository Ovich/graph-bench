// What is known of a version, in its pane: who judged it, what its checks say, what was decided on it, and in one line what
// it was compared with.
import {
	type Comparison,
	DECISION_WORDS,
	type ExperimentComparisons,
	type ExperimentVersion,
	signedGrade,
	type VersionKey,
} from "@graph-bench/contracts";
import { Fragment, type ReactNode, useState } from "react";
import { countOf } from "../../lib/amount-words";
import { Explained } from "../../lib/explained";
import { Moment } from "../idea-parts";
import type { IdeaRow } from "../idea-rows";
import { Baseline } from "./baseline";
import { isCalibrating } from "./calibration";
import { CalibrationWarning } from "./calibration-warning";
import { Decided } from "./comparison-words";
import { RowTip, shortJudge } from "./comparisons-list";
import {
	decisionOf,
	judgedByOf,
	judgedSoFarOf,
	versionOfRow,
} from "./comparisons-reading";
import { EvidenceLead } from "./criterion-evidence";
import { Confirmed } from "./standing";
import { numberOf } from "./version-name";

export function VersionComparisons(props: {
	held: ExperimentComparisons;
	row: IdeaRow;
	onOpen: (n: number) => void;
	/** Its request, folded. */
	children: ReactNode;
}) {
	const { held } = props;
	const version = versionOfRow(held, props.row);
	if (!version) return props.children;
	const decision = decisionOf(held, version.key);
	const isBaseline = version.key === held.reference.version;
	return (
		<div className="cp-version">
			<CalibrationWarning held={held} versions={[version.key]} />
			{isBaseline ? (
				<Baseline held={held} />
			) : (
				decision && (
					<div className="cp-decision">
						<Decided decision={decision} />
						<p>
							<Confirmed held={held} decision={decision} />
						</p>
						{decision.confirmation?.evidence?.length ? (
							<div className="cp-confirmation" data-testid="confirmation">
								<h4>confirmation</h4>
								<EvidenceLead
									evidence={decision.confirmation.evidence}
									targets={decision.confirmation.targets}
								/>
							</div>
						) : null}
					</div>
				)
			)}
			{version.opinions.map((opinion) => (
				<p key={`${opinion.by}${opinion.at}`}>
					<b>{opinion.by}</b> {DECISION_WORDS[opinion.kind]}: {opinion.words}{" "}
					<Moment at={opinion.at} what="said" />
				</p>
			))}
			{props.children}
			{!isBaseline && (
				<>
					<p>
						<SamplesOf held={held} version={version} />
					</p>
					<Compared held={held} of={version.key} onOpen={props.onOpen} />
				</>
			)}
		</div>
	);
}

/** The baseline's samples are folded to their line: what is known of it comes first. */
export function foldedSamplesOf(held: ExperimentComparisons, row: IdeaRow) {
	const version = versionOfRow(held, row);
	return version?.key === held.reference.version ? (
		<SamplesOf held={held} version={version} />
	) : undefined;
}

/** `252 samples, 21 cases · 3 judges · dates 244/252`. */
function SamplesOf(props: {
	held: ExperimentComparisons;
	version: ExperimentVersion;
}) {
	const { held, version } = props;
	const judgedBy = judgedByOf(held, version);
	const soFar = judgedSoFarOf(held, version);
	return (
		<>
			{countOf(version.answers, "sample")}, {countOf(version.cases, "case")}
			{judgedBy && (
				<>
					{" "}
					· <b title={judgedBy}>{shortJudge(judgedBy)}</b>
				</>
			)}
			{soFar && `, ${soFar}`}
			{version.checks.map((check) => (
				<Fragment key={check.name}>
					{" · "}
					{check.name} <b>{check.count}</b>/{check.of}
				</Fragment>
			))}
		</>
	);
}

const SHOWN = 8;
/** `v7 +0.8 · v7 n.s. · v11 judging`: the newest first, how far it stood from each; pressed, the comparison itself. */
function Compared(props: {
	held: ExperimentComparisons;
	of: VersionKey;
	onOpen: (n: number) => void;
}) {
	const { held, of } = props;
	const [all, setAll] = useState(false);
	const met = held.comparisons.filter(
		(each) => each.kind !== "selfCheck" && (each.a === of || each.b === of),
	);
	if (met.length === 0) return null;
	return (
		<p className="cp-compared" data-testid="compared">
			<span>compared</span>
			{(all ? met : met.slice(0, SHOWN)).map((each) => (
				<Explained
					key={each.n}
					says={
						<>
							<RowTip
								held={held}
								row={{ key: "", at: each.at, comparison: each }}
							/>
							<BothSides held={held} comparison={each} />
						</>
					}
					onPress={() => props.onOpen(each.n)}
				>
					{numberOf(held, each.a === of ? each.b : each.a)}{" "}
					<StoodOf comparison={each} of={of} />
				</Explained>
			))}
			{!all && met.length > SHOWN && (
				<button type="button" className="cp-link" onClick={() => setAll(true)}>
					+{met.length - SHOWN} more
				</button>
			)}
		</p>
	);
}

/** As the other one did against this one: `v10 +0.8`, green, is v10 that won. */
function StoodOf({
	comparison,
	of,
}: {
	comparison: Comparison;
	of: VersionKey;
}) {
	const { kind, numbers, a } = comparison;
	if (!numbers)
		return <i>{isCalibrating(comparison) ? "correcting" : "judging"}</i>;
	if (kind === "look") return <i>pilot</i>;
	if (numbers.verdict === "not certain" || !numbers.grades) return <i>n.s.</i>;
	const isA = a !== of;
	return (
		<b className={(numbers.verdict === "better") === isA ? "up" : "down"}>
			{signedGrade(numbers.grades.value * (isA ? 1 : -1))}
		</b>
	);
}

/** `v10 +0.8 against v7 · v7 −0.8 against v10`. */
function BothSides(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
}) {
	const { held, comparison } = props;
	const { a, b, numbers } = comparison;
	const value = numbers?.grades?.value;
	if (value === undefined || comparison.kind === "selfCheck") return null;
	const [one, other] = [numberOf(held, a), numberOf(held, b)];
	return (
		<p className="f">
			{one} {signedGrade(value)} against {other} · {other} {signedGrade(-value)}{" "}
			against {one}
		</p>
	);
}
