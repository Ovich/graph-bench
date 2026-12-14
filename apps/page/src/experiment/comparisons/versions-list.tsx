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
import {
	DecisionCell,
	differenceOf,
	shortJudge,
	toneOf,
} from "./comparisons-list";
import {
	decisionOf,
	isUnchanged,
	judgedByOf,
	nameOf,
	ORIGINAL,
	versionOfRow,
} from "./comparisons-reading";
import { DayLine, RowTime, TipRow } from "./tip-row";
import { numberOf, VersionNumber } from "./version-name";

export function VersionsList(props: {
	/** Absent for a lab outside any experiment: its tries, and nothing compared. */
	held?: ExperimentComparisons;
	rows: IdeaRow[];
	opened?: string;
	/** Words are looked for: what holds them is shown. */
	isSearched: boolean;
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
			<span>{countOf(sumOf(unchanged, "tryCount"), "answer")}</span>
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
				return (
					<Fragment key={row.key}>
						{index === listed.length && line}
						<DayLine at={sentAt(row)} above={above && sentAt(above)} />
						<TipRow
							rowKey={row.key}
							address={`v:${newestRoundOf(row).variant}`}
							open={row.key === props.opened}
							testId="version-row"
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
							{row.rounds.some((round) => round.sending) ? (
								<span className="c-time">sending</span>
							) : (
								<RowTime at={sentAt(row)} />
							)}
							{held && version && (
								<>
									<span className="c-step">
										{newest && (
											<>
												<b className={toneOf(newest)}>
													{differenceOf(newest.numbers?.grades)}
												</b>{" "}
												vs{" "}
												{newest.b === ORIGINAL ? (
													<>
														orig<i className="wide">inal</i>
														<i className="short">.</i>
													</>
												) : (
													numberOf(held, newest.b)
												)}
												{newest.rubric !== inForce && (
													<i className="under">, rubric {newest.rubric}</i>
												)}
											</>
										)}
									</span>
									<span className="c-judges">
										{shortJudge(judgedByOf(held, version))}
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
							{!held && <span className="c-tries">{row.tryCount} tries</span>}
							<span className="c-lost">
								{row.lost > 0 && `${row.lost} no reply`}
							</span>
							<span className="c-cost">
								{dollarsOf(version ? version.cost : row.cost)}
							</span>
							{version?.key === held?.reference.version && !decision ? (
								<span className="c-did">
									<b>to beat</b>
								</span>
							) : (
								<DecisionCell decision={decision} />
							)}
						</TipRow>
					</Fragment>
				);
			})}
			{!isUnfolded && line}
		</div>
	);
}

const sumOf = (rows: IdeaRow[], what: "tryCount" | "cost"): number =>
	rows.reduce((sum, row) => sum + row[what], 0);

/** Its newest whole comparison under each rubric, else its newest look; the newest rubric first. */
function newestByRubric(
	held: ExperimentComparisons,
	version: ExperimentVersion,
): Comparison[] {
	const met = held.comparisons.filter(
		(each) =>
			each.a === version.key &&
			each.numbers &&
			each.kind !== "same" &&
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
			{version && momentWordsOf(version.at) !== momentWordsOf(row.at) && (
				<p className="f">last answer {momentWordsOf(row.at)}</p>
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
						{differenceOf(each.numbers?.grades)} against{" "}
						{numberOf(held, each.b)},{" "}
						{each.kind === "look" ? "a look" : each.numbers?.verdict}
					</p>
				))}
			{decision && <p>“{decision.humanWords ?? decision.words}”</p>}
		</>
	);
}
