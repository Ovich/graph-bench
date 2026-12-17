// What is known of a version, in its pane: who judged it, what its checks say, what was decided on it, and in one line what
// it was compared with.
import {
	type Comparison,
	DECISION_WORDS,
	type ExperimentComparisons,
	type ExperimentVersion,
	type VersionKey,
} from "@graph-bench/contracts";
import { Fragment, type ReactNode, useState } from "react";
import { countOf } from "../../lib/amount-words";
import { Explained } from "../../lib/explained";
import { Moment } from "../idea-parts";
import type { IdeaRow } from "../idea-rows";
import { Baseline } from "./baseline";
import { CalibrationWarning } from "./calibration-warning";
import { Decided, unfinishedWord } from "./comparison-words";
import { RowTip, shortJudge } from "./comparisons-list";
import {
	decisionOf,
	judgedByOf,
	judgedSoFarOf,
	versionOfRow,
} from "./comparisons-reading";
import {
	betterSideWords,
	EvidenceLead,
} from "./criterion-evidence";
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
/** `with original: v7 better on clear · with v11: judging`: the newest first, the better side the subject; pressed, the comparison itself. */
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
						<RowTip
							held={held}
							row={{ key: "", at: each.at, comparison: each }}
						/>
					}
					onPress={() => props.onOpen(each.n)}
				>
					with {numberOf(held, each.a === of ? each.b : each.a)}:{" "}
					<StoodOf held={held} comparison={each} />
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

/** What it found, in the compared version's words (criterion-verdicts#D1): no grade step, no side above the other. */
function StoodOf(props: {
	held: ExperimentComparisons;
	comparison: Comparison;
}) {
	const { kind, numbers, a, b } = props.comparison;
	if (!numbers) return <i>{unfinishedWord(props.comparison)}</i>;
	if (kind === "look") return <i>pilot</i>;
	const names = { a: numberOf(props.held, a), b: numberOf(props.held, b) };
	return <i>{betterSideWords(numbers.evidence ?? [], names) || "judged"}</i>;
}
