// One version, the middle panel: what it changed and what it is read against, how far it is, its result question by
// question, then every case it is run on: the same rows in the same places from its first replay to its last answer. Read against another version, the same cases and outputs stand beside that one's.
import {
	CALIBRATION_PAIRS,
	type ComparisonDetail,
	noneWordsOf,
	type OverviewComparison,
	type OverviewExperiment,
	type OverviewVersion,
	type VersionDiff,
} from "@graph-bench/contracts";
import { useMemo, useRef, useState } from "react";
import { countOf } from "../lib/amount-words";
import { useVersionedRead } from "../lib/versioned-read";
import { CopyForAgent, restAskOf } from "./agent-ask";
import { calibrationAddressOf } from "./calibration-address";
import { type Unanswered, unansweredOf } from "./case-grid";
import { type CaseChoice, CaseList } from "./case-list";
import { CodeDiff } from "./code-diff";
import { CONFIRMING_WORD, ComparisonsRun } from "./comparisons-run";
import { CriterionGrid } from "./criterion-grid";
import type { ExperimentPlace } from "./experiment-places";
import { useExperimentsInstance } from "./instance-context";
import { mainQuestionOf, questionsOf } from "./questions";
import { comparisonDetailsOf } from "./result-details";
import { StageSteps } from "./stage";
import { boxDurationOf } from "./stage-time";
import { dayTimeOf, sinceOf } from "./verdict-figures";
import { Tag } from "./verdict-parts";
import {
	DecidedTag,
	isBeforeResult,
	PartlyWords,
	placeOf,
	ResultWord,
	stageOf,
} from "./version-list";
import { showWave } from "./wave-band";

/** What a version can be read against: its newest comparison with each, the original first, those that confirm it last. */
export function sidesOf(
	{ comparisons, versions }: OverviewExperiment,
	version: string,
	shown?: number,
): OverviewComparison[] {
	const original = versions.find((each) => each.original)?.name;
	const own = comparisons.filter(({ b }) => b === version);
	const rank = ({ a, isConfirming }: OverviewComparison) =>
		isConfirming ? 2 : a === original ? 0 : 1;
	return own
		.filter(
			(each) =>
				each.n === shown ||
				own.find(
					({ a, isConfirming }) =>
						a === each.a && isConfirming === each.isConfirming,
				) === each,
		)
		.sort((one, other) => rank(one) - rank(other) || other.n - one.n);
}

/** The steps to the panel's neighbours and the way out of it: `‹ 6 of 7 › ×`; one that is none of those listed, `–`. */
export function Steps(props: {
	at: number;
	of: number;
	what: string;
	/** What the panel is of, when it is stepped by something smaller. */
	closes?: string;
	onStep: (by: 1 | -1) => void;
	onClose: () => void;
}) {
	const { at, of, what, onStep } = props;
	return (
		<span className="xp-steps">
			<button
				type="button"
				aria-label={`previous ${what}`}
				disabled={at <= 0}
				onClick={() => onStep(-1)}
			>
				‹
			</button>
			{at < 0 ? "–" : at + 1} of {of}
			<button
				type="button"
				aria-label={`next ${what}`}
				disabled={at >= of - 1}
				onClick={() => onStep(1)}
			>
				›
			</button>
			<CloseButton what={props.closes ?? what} onClose={props.onClose} />
		</span>
	);
}

export const CloseButton = (props: { what: string; onClose: () => void }) => (
	<button
		type="button"
		aria-label={`close the ${props.what}`}
		title="Close (Esc)"
		onClick={props.onClose}
	>
		×
	</button>
);

/** The version's code against the original, read once asked for. */
function VersionCode(props: {
	experiment: number;
	version: string;
	commit: string;
}) {
	const reading = useVersionedRead<VersionDiff>(
		`/api/experiments/${props.experiment}/versions/${encodeURIComponent(props.version)}/diff`,
		props.commit,
	);
	if (!reading) return null;
	return "value" in reading ? (
		<CodeDiff diff={reading.value} />
	) : (
		<p className="xp-err">{reading.problem}</p>
	);
}

/** When its last line started while it is at work or stopped, else when it was judged and how long that took, always in the
 * same room; how far it is, the boxes under the head say. */
function Standing(props: {
	version: OverviewVersion | undefined;
	comparison: OverviewComparison | undefined;
}) {
	const { version, comparison } = props;
	const now = Date.now();
	const wordsOf = () => {
		const startedAt =
			version?.progress?.startedAt ?? version?.stopped?.startedAt;
		if (startedAt) return `started ${sinceOf(startedAt, now)}`;
		if (!comparison) {
			const times = version?.stage?.times ?? [];
			const itself = times.find((each) => each.at === 3 && each.endedAt);
			// the original against itself is no comparison of the list: its own judging says when
			if (itself?.endedAt) return `judged ${sinceOf(itself.endedAt, now)}`;
			const replayed = times.findLast((each) => each.startedAt);
			return replayed?.startedAt
				? `started ${sinceOf(replayed.startedAt, now)}`
				: "not judged";
		}
		const { judgedAt, startedAt: from } = comparison;
		if (!judgedAt) return `started ${sinceOf(from ?? comparison.at, now)}`;
		const took =
			from && !version?.original
				? ` · ${boxDurationOf(Date.parse(judgedAt) - Date.parse(from))}`
				: "";
		return `judged ${sinceOf(judgedAt, now)}${took}`;
	};
	return (
		<span
			className="xp-standing"
			title={
				comparison && `The judges were asked on ${dayTimeOf(comparison.at)}`
			}
		>
			{wordsOf()}
		</span>
	);
}

/** What it came to, beside its name: that it was confirmed, else its result in one word; none while its replays come in
 * or once its line stopped, which the boxes say. */
function VersionResult(props: {
	experiment: OverviewExperiment;
	version: OverviewVersion | undefined;
}) {
	const { experiment, version } = props;
	if (!version) return null;
	return (
		<>
			<DecidedTag decided={version.decided} />
			{version.decided?.kind !== "confirmed" && !isBeforeResult(version) && (
				<ResultWord experiment={experiment} version={version} />
			)}
			<PartlyWords version={version} />
		</>
	);
}

/** What is wrong with the comparison itself: a result is never read without it. */
function StateTags({ comparison }: ComparisonDetail) {
	if (!comparison) return null;
	return (
		<>
			{comparison.failures?.map(({ version, failed, of: replays, why }) => (
				<Tag key={version} tone="err" title={[...new Set(why)].join("\n")}>
					{version === comparison.b ? "" : `${version}: `}
					{failed} of {replays} failed
				</Tag>
			))}
			{comparison.checksFailed.length > 0 && (
				<Tag tone="err" title={comparison.checksFailed.join("\n")}>
					a check did not run
				</Tag>
			)}
		</>
	);
}

/** The original opened by itself, on its own replays (runs-cases-waves#D8). */
const OriginalHead = (props: {
	version: OverviewVersion;
	comparison: OverviewComparison | undefined;
	onClose: () => void;
}) => (
	<>
		<header className="xp-top" data-component="VersionHead" tabIndex={-1}>
			<code>original</code>
			<h2>the code as it was</h2>
			<PartlyWords version={props.version} />
			<span className="xp-steps">
				<CloseButton what="original" onClose={props.onClose} />
			</span>
		</header>
		<div className="xp-sub xp-sides">
			<div>
				<span>against itself</span>
			</div>
			<Standing version={props.version} comparison={props.comparison} />
		</div>
	</>
);

/** What of the cases must be in sight for them to stay where they are. */
const SEEN = 200;

/** The cases brought up when too little of them is in sight; else the numbers pressed stay in sight with them. */
function intoView(cases: HTMLElement | null) {
	const panel = cases?.parentElement?.getBoundingClientRect();
	if (panel && cases && cases.getBoundingClientRect().top > panel.bottom - SEEN)
		cases.scrollIntoView({ block: "start", behavior: "smooth" });
}

export function VersionPanel(props: {
	experiment: OverviewExperiment;
	detail: ComparisonDetail;
	choice: CaseChoice;
	pair?: string;
	/** Another version, or this one against another: the case open stays, where it has it. */
	onTurn: (place: ExperimentPlace) => void;
	/** A pair of it, opened, or closed when it is the one open. */
	onPair: (pair: string) => void;
	onClose: () => void;
	onAddress: (address: string) => void;
	/** Beside a case: the panel folded to a strip, the case given its width. */
	onFold?: () => void;
}) {
	const { experiment, detail, onAddress } = props;
	const { comparison, a, b: name } = detail;
	/** One judgment is in: from then on its pairs are offered to label. */
	const isAnyAnswered = comparison?.verdicts.some(
		({ answered }) => answered.count > 0,
	);
	const [openCode, setOpenCode] = useState<string>();
	const cases = useRef<HTMLDivElement>(null);
	const version = detail.versions.b;
	const openComparison = (n: number) =>
		props.onTurn({ experiment: experiment.n, comparison: n });
	const readable = experiment.versions.flatMap((each) => {
		const place = each.original ? undefined : placeOf(experiment, each);
		return place ? [{ ...each, place }] : [];
	});
	const shown = experiment.versions.find((each) => each.name === name);
	/** The comparison open, as the experiment's own reading times it. */
	const timed = experiment.comparisons.find(({ n }) => n === comparison?.n);
	const at = readable.findIndex((each) => each.name === name);
	const sides = sidesOf(experiment, name, comparison?.n);
	const restsOn = comparisonDetailsOf(detail).join("\n") || undefined;
	const stage = shown && stageOf(shown);
	const isCodeOpen = openCode === name;
	const questions = useMemo(() => questionsOf(detail), [detail]);
	const project = useExperimentsInstance()?.project.name;
	const ask =
		project &&
		experiment.phase === "running" &&
		!shown?.progress &&
		restAskOf(
			{
				version: name,
				address: `gbench://${project}/exp:${experiment.n}/${name}`,
			},
			detail.untried ?? [],
			shown?.partly,
		);
	return (
		<>
			{shown?.original ? (
				<OriginalHead
					version={shown}
					comparison={timed}
					onClose={props.onClose}
				/>
			) : (
				<>
					<header className="xp-top" data-component="VersionHead" tabIndex={-1}>
						<code title={version && `Commit ${version.commit.slice(0, 7)}`}>
							{name}
						</code>
						{version?.why && <h2>{version.why}</h2>}
						<VersionResult experiment={experiment} version={shown} />
						{/* with cases not tried, it stands over their rows */}
						{ask && !detail.untried?.length && <CopyForAgent sentence={ask} />}
						<StateTags {...detail} />
						{props.onFold && (
							<button
								type="button"
								className="xp-link xp-fold-button"
								data-testid="version-fold"
								title="Fold this panel: the case takes its width"
								onClick={props.onFold}
							>
								◂ fold
							</button>
						)}
						<Steps
							at={at}
							of={readable.length}
							what="version"
							onStep={(by) => {
								const next = readable[at + by];
								if (next) props.onTurn(next.place);
							}}
							onClose={props.onClose}
						/>
					</header>
					<div className="xp-sub xp-sides">
						<div>
							<span className="xp-against">
								against
								<span className="xp-seg">
									{sides.length ? (
										sides.map((each) => (
											<button
												type="button"
												key={each.n}
												aria-pressed={each.n === comparison?.n}
												title={[
													sideToldOf(experiment, each),
													...(each.n === comparison?.n && restsOn
														? [restsOn]
														: []),
												].join("\n")}
												onClick={() => openComparison(each.n)}
											>
												{sideWordsOf(sides, each)}
											</button>
										))
									) : (
										// against itself, or read before any judge: there is no other side to choose
										<button
											type="button"
											aria-pressed="true"
											title={[
												"Compared with the original.",
												...(restsOn ? [restsOn] : []),
											].join("\n")}
										>
											{a}
										</button>
									)}
								</span>
							</span>
							{version && version.changes.length > 0 && (
								<button
									type="button"
									className="xp-link"
									aria-expanded={isCodeOpen}
									title="What this version changed in the code"
									onClick={() => setOpenCode(isCodeOpen ? undefined : name)}
								>
									Code · {countOf(version.changes.length, "file")}
								</button>
							)}
							<ComparisonsRun
								experiment={experiment}
								against={a}
								sides={sides}
								shown={comparison?.n}
								onComparison={openComparison}
							/>
							{experiment.toLabel && isAnyAnswered ? (
								<button
									type="button"
									className="xp-link"
									onClick={() =>
										onAddress(
											calibrationAddressOf({ experiment: experiment.n }),
										)
									}
								>
									{countOf(experiment.toLabel, "pair")} to label
								</button>
							) : (
								!timed?.judgedAt && (
									// D2-1: the place the pairs to label will have once a version is judged, a draw at its widest:
									// the links never take a line more when they come
									<span className="xp-to-come" aria-hidden="true">
										{CALIBRATION_PAIRS} pairs to label
									</span>
								)
							)}
						</div>
						<Standing version={shown} comparison={timed} />
					</div>
				</>
			)}
			{/* W-16: the stage as it stands, running or done, then the table */}
			{stage && (
				<StageSteps
					stage={stage}
					version={name}
					isOriginal={shown?.original}
					isAtRest={shown?.original && !shown.progress}
					confirmation={
						timed?.isConfirming && timed.judgedAt
							? {
									// what an earlier confirmation was judged on counts too
									judgments:
										shown?.stage?.times?.find(({ at }) => at === 4)?.done ??
										judgmentsOf(comparison),
									...timed,
								}
							: undefined
					}
					onWave={(n) => showWave(cases.current, n)}
				/>
			)}
			{isCodeOpen && version && (
				<VersionCode
					experiment={experiment.n}
					version={name}
					commit={version.commit}
				/>
			)}
			{detail.fewCases && <p className="banner few-cases">{detail.fewCases}</p>}
			{questions.size > 0 && (
				<div className="xp-block">
					<CriterionGrid
						detail={detail}
						choice={props.choice}
						onShow={() => intoView(cases.current)}
						{...(comparison?.beside
							? { onBeside: () => openComparison(comparison.beside?.n ?? 0) }
							: {})}
					/>
				</div>
			)}
			<div ref={cases}>
				{detail.cases.length || detail.untried?.length ? (
					<CaseList
						pairs={detail.pairs}
						cases={detail.cases}
						threads={detail.conversations}
						untried={detail.untried}
						inRound={shown?.inRound}
						isEnded={experiment.phase !== "running"}
						ask={ask || undefined}
						a={a}
						b={name}
						disputed={detail.experiment.disputed}
						unanswered={unansweredIn(experiment, detail)}
						questions={questions}
						mainQuestion={mainQuestionOf(detail)}
						choice={props.choice}
						shown={props.pair}
						onPair={props.onPair}
					/>
				) : (
					<NoCase experiment={experiment} />
				)}
			</div>
		</>
	);
}

/** None played yet, or runs came in and none of them is a case: why. */
const NoCase = ({ experiment }: { experiment: OverviewExperiment }) => (
	<>
		<div className="cases-h">
			<h3>Cases</h3>
			<span className="xp-faint">{noneWordsOf("case", experiment.phase)}</span>
		</div>
		{experiment.noCase && <p className="xp-faint">{experiment.noCase.why}</p>}
	</>
);

/** What a pair of it with no answer yet says. */
export function unansweredIn(
	{ versions }: OverviewExperiment,
	{ b, comparison }: ComparisonDetail,
): Unanswered {
	const shown = versions.find(({ name }) => name === b);
	return unansweredOf({
		isAsked: comparison !== undefined,
		isHalted: shown !== undefined && stageOf(shown)?.halt !== undefined,
		isUnderway: shown?.progress !== undefined,
	});
}

const judgmentsOf = (comparison: ComparisonDetail["comparison"]): number =>
	(comparison?.files ?? []).reduce((sum, { answered }) => sum + answered, 0);

/** What a side is, in one sentence. */
function sideToldOf(
	{ versions }: OverviewExperiment,
	{ a, isConfirming }: OverviewComparison,
): string {
	const isOriginal = versions.some(
		({ name, original }) => original && name === a,
	);
	if (!isOriginal) return `Compared with ${a}.`;
	return isConfirming
		? "Compared with the original, on conversations it had not run on."
		: "Compared with the original.";
}

/** `original`, `original · confirmation`; one that isn't the newest of its kind says when it was judged. */
const sideWordsOf = (
	sides: readonly OverviewComparison[],
	{ n, a, isConfirming, at }: OverviewComparison,
): string =>
	[
		a,
		...(isConfirming ? [CONFIRMING_WORD] : []),
		...(sides.some(
			(each) =>
				each.a === a && each.isConfirming === isConfirming && each.n > n,
		)
			? [dayTimeOf(at)]
			: []),
	].join(" · ");
