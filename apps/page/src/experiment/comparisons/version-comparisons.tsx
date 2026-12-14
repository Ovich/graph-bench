// A version's comparisons, in its pane: what was decided on it, what it was compared with, and what was compared with it.
import type { Comparison, ExperimentComparisons } from "@graph-bench/contracts";
import { Fragment } from "react";
import { countOf } from "../../lib/amount-words";
import { Moment, RowMoment } from "../idea-parts";
import type { IdeaRow } from "../idea-rows";
import { isBeingJudgedByHuman } from "./blind-judging";
import { Decided, Found } from "./comparison-words";
import {
	BEING_JUDGED,
	decisionOf,
	judgedByOf,
	judgedSoFarOf,
	nameOf,
	versionOfRow,
} from "./comparisons-reading";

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
	const met = (words: string, side: "a" | "b") => {
		const other = side === "a" ? "b" : "a";
		const comparisons = held.comparisons.filter(
			(each: Comparison) => each.kind !== "same" && each[side] === version.key,
		);
		return (
			comparisons.length > 0 && (
				<section className="cp-met">
					<h4>{words}</h4>
					{comparisons.map((each) => (
						<button
							type="button"
							key={each.n}
							onClick={() => props.onOpen(each.n)}
						>
							<RowMoment at={each.at} what="compared" />
							<span>{nameOf(held, each[other])}</span>
							<Found comparison={each} />
						</button>
					))}
				</section>
			)
		);
	};
	return (
		<div className="cp-version">
			{held.comparisons.some(
				(each) =>
					isBeingJudgedByHuman(each) &&
					(each.a === version.key || each.b === version.key),
			) && (
				<p className="cp-differ" data-testid="judging-its-answers">
					you are judging answers of this version: reading them here gives the
					side away
				</p>
			)}
			<p>
				{countOf(version.answers, "answer")},{" "}
				{judgedBy !== BEING_JUDGED && "judged by: "}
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
					<Decided held={held} decision={decision} dated />
				</div>
			)}
			{version.opinions.map((opinion) => (
				<p key={`${opinion.by}${opinion.at}`}>
					<b>{opinion.by}</b> {opinion.kind}: {opinion.words}{" "}
					<Moment at={opinion.at} what="said" />
				</p>
			))}
			{met("compared with", "a")}
			{met("others compared with it", "b")}
		</div>
	);
}
