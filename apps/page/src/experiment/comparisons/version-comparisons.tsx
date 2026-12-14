// A version's comparisons, in its pane: what was decided on it, what it was compared with, and what was compared with it.
import {
	type Comparison,
	type ExperimentComparisons,
	keepWords,
} from "@graph-bench/contracts";
import { Fragment } from "react";
import { countOf } from "../../lib/amount-words";
import { Explained } from "../../lib/explained";
import { Moment } from "../idea-parts";
import type { IdeaRow } from "../idea-rows";
import { Decided, Found } from "./comparison-words";
import {
	BEING_JUDGED,
	decisionOf,
	judgedByOf,
	judgedSoFarOf,
	nameOf,
	ORIGINAL,
	versionOfRow,
} from "./comparisons-reading";
import { JudgingWarning } from "./judging-warning";
import { SAYS } from "./says";
import { DayLine, RowTime } from "./tip-row";
import { numberOf } from "./version-name";

export function VersionComparisons(props: {
	held: ExperimentComparisons;
	row: IdeaRow;
	onOpen: (n: number) => void;
}) {
	const { held } = props;
	const version = versionOfRow(held, props.row);
	if (!version) return null;
	const decision = decisionOf(held, version.key);
	const judgedBy = judgedByOf(held, version);
	const soFar = judgedSoFarOf(held, version);
	const met = (words: string, side: "a" | "b", above?: string) => {
		const other = side === "a" ? "b" : "a";
		const comparisons = held.comparisons.filter(
			(each: Comparison) => each.kind !== "same" && each[side] === version.key,
		);
		return (
			comparisons.length > 0 && (
				<section className="cp-met">
					<h4>{words}</h4>
					{comparisons.map((each, index) => (
						<Fragment key={each.n}>
							<DayLine
								at={each.at}
								above={comparisons[index - 1]?.at ?? above}
							/>
							<button type="button" onClick={() => props.onOpen(each.n)}>
								<RowTime at={each.at} />
								<span>
									<code>{numberOf(held, each[other])}</code>{" "}
									{each[other] !== ORIGINAL && nameOf(held, each[other])}
								</span>
								<Found comparison={each} />
							</button>
						</Fragment>
					))}
				</section>
			)
		);
	};
	return (
		<div className="cp-version">
			<JudgingWarning held={held} versions={[version.key]} />
			<p>
				{countOf(version.answers, "answer")},{" "}
				{judgedBy !== BEING_JUDGED &&
					!judgedBy.startsWith("marked by") &&
					"judged by: "}
				<b>{judgedBy}</b>
				{soFar && `, ${soFar}`}
				{version.checks.map((check) => (
					<Fragment key={check.name}>
						{" · "}
						{check.name} <b>{check.count}</b>/{check.of}{" "}
						<small>{check.by}</small>
					</Fragment>
				))}
			</p>
			{decision && (
				<div className="cp-decision">
					<Decided decision={decision} dated />
					{decision.confirmation && (
						<p data-testid="keep-words">
							{keepWords(numberOf(held, version.key), decision.confirmation)
								.split(/(kept for now)/)
								.map((part) =>
									part === "kept for now" ? (
										<Explained key={part} says={SAYS.keptForNow}>
											{part}
										</Explained>
									) : (
										part
									),
								)}
						</p>
					)}
				</div>
			)}
			{version.opinions.map((opinion) => (
				<p key={`${opinion.by}${opinion.at}`}>
					<b>{opinion.by}</b> {opinion.kind}: {opinion.words}{" "}
					<Moment at={opinion.at} what="said" />
				</p>
			))}
			{met("compared with", "a")}
			{met(
				"others compared with it",
				"b",
				held.comparisons.findLast(
					(each) => each.kind !== "same" && each.a === version.key,
				)?.at,
			)}
		</div>
	);
}
