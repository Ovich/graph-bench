// One version, the middle panel: what it changed and what it is read against, how far it is, its result question by
// question, then every case it is run on: the same rows in the same places from its first replay to its last answer. Read against another version, the same cases and outputs stand beside that one's.
import {
	CALIBRATION_PAIRS,
	type ComparisonDetail,
	judgedTakenOutWords,
	type OverviewComparison,
	type OverviewExperiment,
	type OverviewVersion,
	type VersionDiff,
} from "@graph-bench/contracts";
import { useMemo, useRef, useState } from "react";
import { countOf } from "../lib/amount-words";
import { useVersionedRead } from "../lib/versioned-read";
import { calibrationAddressOf } from "./calibration-address";
import { type CaseChoice, CaseList } from "./case-list";
import { CodeDiff } from "./code-diff";
import {
	CONFIRMING_WORD,
	ComparisonsRun,
	isEarlierOf,
} from "./comparisons-run";
import { CriterionGrid } from "./criterion-grid";
import { everyVersionOf } from "./every-version";
import type { ExperimentPlace } from "./experiment-places";
import { GradeHint } from "./grade-hint";
import { MoreCases } from "./more-cases";
import { judgingOf } from "./now-doing";
import { mainQuestionOf, numbersOf, questionsOf } from "./questions";
import { comparisonDetailsOf } from "./result-details";
import { StageSteps } from "./stage";
import { boxDurationOf } from "./stage-time";
import { dayTimeOf, isOnEarlierRubric, sinceOf } from "./verdict-figures";
import { Tag } from "./verdict-parts";
import { DecidedTag, placeOf, ResultWord, stageOf } from "./version-list";
import { showWave } from "./wave-segments";

/** What a version can be read against: its newest comparison with each, the original first, those that confirm it last. */
export function sidesOf(
	{ comparisons, versions }: OverviewExperiment,
	version: string,
	shown?: number,
): OverviewComparison[] {
	const own = comparisonsOf({ comparisons, versions }, version);
	return own.filter((each) => each.n === shown || !isEarlierOf(own, each));
}

/** Every comparison of a version, those by an earlier rubric too: the original first, the newest of each first. */
export function comparisonsOf(
	{
		comparisons,
		versions,
	}: Pick<OverviewExperiment, "comparisons" | "versions">,
	version: string,
): OverviewComparison[] {
	const original = versions.find((each) => each.original)?.name;
	const rank = ({ a, isConfirming }: OverviewComparison) =>
		isConfirming ? 2 : a === original ? 0 : 1;
	return comparisons
		.filter(({ b }) => b === version)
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
export function Standing(props: {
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
			{/* what is judged stays while more of its cases run (runs-cases-waves#D43) */}
			{version.decided?.kind !== "confirmed" &&
				!stageOf(version)?.halt &&
				// on another rubric than the one read here: the list says it
				!version.judgedAnew && (
					<ResultWord experiment={experiment} version={version} />
				)}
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

/** What of the cases must be in sight for them to stay where they are. */
const SEEN = 200;

/** The cases brought up when too little of them is in sight; else the numbers pressed stay in sight with them. */
export function intoView(cases: HTMLElement | null) {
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
	const readable = everyVersionOf(experiment).flatMap((each) => {
		const place = each.original ? undefined : placeOf(experiment, each);
		return place ? [{ ...each, place }] : [];
	});
	const shown = everyVersionOf(experiment).find((each) => each.name === name);
	/** The comparison open, as the experiment's own reading times it. */
	const timed = experiment.comparisons.find(({ n }) => n === comparison?.n);
	/** Each against has cases of its own; before one there is the version alone. */
	const covered = timed?.stands
		? timed
		: detail.isConfirming
			? shown?.confirming
			: shown;
	const at = readable.findIndex((each) => each.name === name);
	const sides = sidesOf(experiment, name, comparison?.n);
	const restsOn = comparisonDetailsOf(detail).join("\n") || undefined;
	const stage = shown && stageOf(shown);
	const isCodeOpen = openCode === name;
	const questions = useMemo(() => questionsOf(detail), [detail]);
	return (
		<>
			<header className="xp-top" data-component="VersionHead" tabIndex={-1}>
				<code title={version && `Commit ${version.commit.slice(0, 7)}`}>
					{name}
				</code>
				{version?.why && <h2>{version.why}</h2>}
				<VersionResult experiment={experiment} version={shown} />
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
							{sides.length || shown?.confirming ? (
								sides.map((each) => (
									<button
										type="button"
										key={each.n}
										aria-pressed={each.n === comparison?.n}
										title={[
											sideToldOf(experiment, each),
											...(each.n === comparison?.n && restsOn ? [restsOn] : []),
										].join("\n")}
										onClick={() => openComparison(each.n)}
									>
										{sideWordsOf(sides, each, shown?.confirming !== undefined)}
									</button>
								))
							) : (
								// read before any judge: there is no other side to choose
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
							{/* from its first replay on, before its judges: its place among the sides already */}
							{shown?.confirming && (
								<button
									type="button"
									aria-pressed={detail.isConfirming === true}
									title={CONFIRMING_TOLD}
									onClick={() =>
										props.onTurn({
											experiment: experiment.n,
											version: name,
											isConfirming: true,
										})
									}
								>
									{[a, CONFIRMING_WORD].join(" · ")}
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
						sides={comparisonsOf(experiment, name)}
						shown={comparison?.n}
						onComparison={openComparison}
					/>
					{experiment.toLabel && isAnyAnswered ? (
						<button
							type="button"
							className="xp-link"
							onClick={() =>
								onAddress(calibrationAddressOf({ experiment: experiment.n }))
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
			{/* W-16: the stage as it stands, running or done, then the table */}
			{stage && (
				<StageSteps
					stage={stage}
					version={name}
					against={shown?.against}
					isJudgeAwaited={judgingOf(experiment, name) === "waiting for a judge"}
					isStopped={
						!shown?.progress &&
						stage.unit === "replays" &&
						(stage.done ?? 0) < (stage.of ?? 0)
					}
					confirmation={
						timed?.isConfirming && timed.judgedAt
							? {
									// what an earlier confirmation was judged on counts too
									replays:
										shown?.stage?.times?.find(({ at }) => at === 4)?.done ??
										comparison?.pairs ??
										0,
									...timed,
								}
							: undefined
					}
					onWave={(n) => showWave(cases.current, shown?.waves?.[n - 1])}
				/>
			)}
			{isCodeOpen && version && (
				<VersionCode
					experiment={experiment.n}
					version={name}
					commit={version.commit}
				/>
			)}
			{comparison?.judgedTakenOut?.length ? (
				<p className="banner few-cases" data-testid="judged-taken-out">
					{judgedTakenOutWords(comparison.judgedTakenOut)}
				</p>
			) : null}
			{detail.fewCases && <p className="banner few-cases">{detail.fewCases}</p>}
			{questions.size > 0 && (
				<div className="xp-block">
					<CriterionGrid
						detail={detail}
						itself={
							experiment.versions.find(({ original }) => original)?.itself
						}
						isJudging={judgingOf(experiment, name) === "judging"}
						choice={props.choice}
						onShow={() => intoView(cases.current)}
						{...(comparison?.beside
							? { onBeside: () => openComparison(comparison.beside?.n ?? 0) }
							: {})}
					/>
					<GradeHint experiment={experiment} />
				</div>
			)}
			<div ref={cases}>
				<CaseList
					pairs={detail.pairs}
					cases={detail.cases}
					threads={detail.conversations}
					inRound={covered?.inRound}
					stands={covered?.stands}
					replaysIn={covered?.replaysIn}
					everyCase={experiment.everyCase}
					numbers={numbersOf(detail)}
					offer={shown && <MoreCases experiment={experiment} version={shown} />}
					a={a}
					b={name}
					disputed={detail.experiment.disputed}
					isOnEarlierRubric={isOnEarlierRubric(detail.comparison)}
					now={experiment.now}
					questions={questions}
					mainQuestion={mainQuestionOf(detail)}
					choice={props.choice}
					shown={props.pair}
					onPair={props.onPair}
				/>
			</div>
		</>
	);
}

const CONFIRMING_TOLD =
	"Compared with the original, on cases it had not run on.";

/** What a side is, in one sentence. */
function sideToldOf(
	{ versions }: OverviewExperiment,
	{ a, isConfirming }: OverviewComparison,
): string {
	const isOriginal = versions.some(
		({ name, original }) => original && name === a,
	);
	if (!isOriginal) return `Compared with ${a}.`;
	return isConfirming ? CONFIRMING_TOLD : "Compared with the original.";
}

/** `original`, `original · confirmation`; one that isn't the newest of its kind says when it was judged. */
const sideWordsOf = (
	sides: readonly OverviewComparison[],
	{ n, a, isConfirming, at }: OverviewComparison,
	/** Another final check is under way: this one is the earlier. */
	isConfirmedAgain: boolean,
): string =>
	[
		a,
		...(isConfirming ? [CONFIRMING_WORD] : []),
		...(isEarlierOf(sides, { n, a, isConfirming }) ||
		(isConfirming && isConfirmedAgain)
			? [dayTimeOf(at)]
			: []),
	].join(" · ");
