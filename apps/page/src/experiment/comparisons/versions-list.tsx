// The versions of an experiment, a line each, the newest first: how far it stood from what it was compared with, who judged
// it, what scripts counted, what it cost, what was decided. What it is stands on its tip, and whole in the pane.
import type {
	Comparison,
	ExperimentComparisons,
	ExperimentVersion,
} from "@graph-bench/contracts";
import { Fragment, useState } from "react";
import { countOf, dollarsOf } from "../../lib/amount-words";
import { momentWordsOf } from "../../lib/local-time";
import { type IdeaRow, newestRoundOf } from "../idea-rows";
import { Delta } from "./comparison-words";
import { DecisionCell, shortJudge } from "./comparisons-list";
import {
	decisionOf,
	isUnchanged,
	judgedByOf,
	judgesOf,
	nameOf,
	ORIGINAL,
	versionOfRow,
} from "./comparisons-reading";
import { evidenceWords } from "./criterion-evidence";
import { SAYS } from "./says";
import { type Pointing, pointed } from "./steps-graph";
import { DayLine, TipRow } from "./tip-row";
import { numberOf, VersionNumber } from "./version-name";

export function VersionsList(props: {
	/** Absent for a lab outside any experiment: its tries, and nothing compared. */
	held?: ExperimentComparisons;
	rows: IdeaRow[];
	opened?: string;
	/** Words are looked for: what holds them is shown. */
	isSearched: boolean;
	/** A version with a mark lights it, and the chart follows. */
	pointing: Pointing;
	onOpen: (row: IdeaRow) => void;
}) {
	const { held } = props;
	const [isOpen, setOpen] = useState(false);
	const unchanged = held
		? props.rows.filter((row) => isUnchanged(held, row))
		: [];
	const listed = props.rows.filter((row) => !unchanged.includes(row));
	const isUnfolded =
		isOpen ||
		props.isSearched ||
		listed.length === 0 ||
		unchanged.some((row) => row.key === props.opened);
	const rows = isUnfolded ? [...listed, ...unchanged] : listed;
	const inForce = held?.rubrics.at(-1)?.n;
	// its place in the list is its number's, and so is its time
	const sentAt = (row: IdeaRow) =>
		(held && versionOfRow(held, row)?.at) ?? row.at;
	const line = unchanged.length > 0 && (
		<button
			type="button"
			className="day-line rubric"
			data-testid="unchanged-line"
			aria-expanded={isUnfolded}
			onClick={() => setOpen(!isOpen)}
		>
			<i aria-hidden="true">{isUnfolded ? "▾" : "▸"}</i>
			<b>{unchanged.length} with no recorded change</b>
			<span>
				{countOf(
					sumOf(unchanged, "tryCount") - sumOf(unchanged, "lost"),
					"sample",
				)}
			</span>
			<span>{dollarsOf(sumOf(unchanged, "cost"))}</span>
		</button>
	);
	return (
		<div className="cp-list versions" data-testid="versions">
			{rows.map((row, index) => {
				const above = rows[index - 1];
				const version = held && versionOfRow(held, row);
				const decision = held && version && decisionOf(held, version.key);
				const [newest] = held && version ? newestByRubric(held, version) : [];
				// the judges of the comparison its figure is from, else who is known to have judged it
				const judged =
					held &&
					version &&
					(newest?.numbers ? judgesOf(newest) : judgedByOf(held, version));
				return (
					<Fragment key={row.key}>
						{index === listed.length && line}
						<DayLine at={sentAt(row)} above={above && sentAt(above)} />
						<TipRow
							rowKey={row.key}
							address={`v:${newestRoundOf(row).variant}`}
							open={row.key === props.opened}
							testId="version-row"
							pointing={
								newest?.numbers?.grades
									? pointed(props.pointing, newest.n)
									: undefined
							}
							component="experiment-version-row"
							tip={<VersionTip held={held} row={row} version={version} />}
							onOpen={() => props.onOpen(row)}
						>
							<span className="c-version">
								{held && version ? (
									<VersionNumber held={held} of={version.key} />
								) : row.idea ? (
									// numbered by an experiment; outside one it goes by the name it was sent under
									held ? (
										"v…"
									) : (
										newestRoundOf(row).variant
									)
								) : (
									"original"
								)}
							</span>
							{held && version && (
								<>
									<span className="c-step">
										{newest && (
											<>
												<Delta
													step={newest.numbers?.grades}
													verdict={newest.numbers?.verdict}
												/>
												{newest.numbers?.verdict === "not certain" && " n.s."}{" "}
												vs {numberOf(held, newest.b)}
												{newest.rubric !== inForce && (
													<i>, rubric {newest.rubric}</i>
												)}
											</>
										)}
									</span>
									<span className="c-judges" title={judged}>
										{judged && shortJudge(judged)}
									</span>
									<span className="c-judged">
										{held.comparisons.length > 0 &&
											`${version.answersJudged}/${version.answers} judged`}
									</span>
									<span className="c-checks">
										{version.checks.map((check) => (
											<span key={check.name}>
												{check.name} {check.count}/{check.of}
											</span>
										))}
									</span>
								</>
							)}
							<span className="c-cost">
								{((version ? version.cost : row.cost) ?? 0) > 0 &&
									dollarsOf(version ? version.cost : row.cost)}
							</span>
							{version && version.key === held?.reference.version ? (
								<span className="c-did keep">
									<b title={SAYS.baseline}>baseline</b>
								</span>
							) : (
								<DecisionCell decision={decision} />
							)}
							<span className="c-note">
								{unusualOf(held, row, version, newest)}
							</span>
						</TipRow>
					</Fragment>
				);
			})}
			{!isUnfolded && line}
		</div>
	);
}

const sumOf = (rows: IdeaRow[], what: "tryCount" | "cost" | "lost"): number =>
	rows.reduce((sum, row) => sum + row[what], 0);

/** What most versions need not say: a part judged, a check that fails more than in what it was compared with. */
function unusualOf(
	held: ExperimentComparisons | undefined,
	row: IdeaRow,
	_version: ExperimentVersion | undefined,
	_newest: Comparison | undefined,
): string {
	return [
		!held && countOf(row.tryCount - row.lost, "sample"),
		row.rounds.some((round) => round.sending) && "sending",
		row.lost > 0 && `${row.lost} failed`,
	]
		.filter(Boolean)
		.join(", ");
}

/** Its newest whole comparison under each rubric, else its newest look; the newest rubric first. */
function newestByRubric(
	held: ExperimentComparisons,
	version: ExperimentVersion,
): Comparison[] {
	const met = held.comparisons.filter(
		(each) =>
			each.a === version.key &&
			each.numbers &&
			each.kind !== "selfCheck" &&
			!each.fromStart,
	);
	const rubrics = [...new Set(met.map((each) => each.rubric))];
	return rubrics
		.sort((a, b) => b - a)
		.flatMap((n) => {
			const held = met.filter((each) => each.rubric === n);
			return held.find((each) => each.kind === "full") ?? held[0] ?? [];
		});
}

function VersionTip(props: {
	held: ExperimentComparisons | undefined;
	row: IdeaRow;
	version: ExperimentVersion | undefined;
}) {
	const { held, row, version } = props;
	const decision = held && version && decisionOf(held, version.key);
	return (
		<>
			<p>{row.idea ? row.title : "the request as recorded"}</p>
			<p className="f">
				{momentWordsOf(version?.at ?? row.at)}
				{version &&
					momentWordsOf(version.at) !== momentWordsOf(row.at) &&
					`, last sample ${momentWordsOf(row.at)}`}
				, {dollarsOf(version ? version.cost : row.cost)}
			</p>
			{version && version.checks.length > 0 && (
				<p className="f">
					{version.checks
						.map(({ name, count, of }) => `${name} ${count}/${of}`)
						.join(", ")}
				</p>
			)}
			{held && version?.from && (
				<p className="f">
					made from <code>{numberOf(held, version.from)}</code>{" "}
					{version.from !== ORIGINAL && nameOf(held, version.from)}
				</p>
			)}
			{held &&
				version &&
				newestByRubric(held, version).map((each) => (
					<p key={each.n} className="f">
						{held.rubrics.length > 1 && `rubric ${each.rubric}: `}
						<Delta
							step={each.numbers?.grades}
							verdict={each.numbers?.verdict}
						/>{" "}
						vs {numberOf(held, each.b)},{" "}
						{each.numbers &&
							evidenceWords(each.numbers.evidence ?? [], version.targets)}
					</p>
				))}
			{decision && <p>“{decision.humanWords ?? decision.words}”</p>}
		</>
	);
}
