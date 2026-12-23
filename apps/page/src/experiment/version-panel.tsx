// One version, the middle panel: what it changed and what it is read against, how far it is, its result question by
// question, then every case it is run on: the same rows in the same places from its first replay to its last answer. Read against another version, the same cases and outputs stand beside that one's.
import {
	CALIBRATION_PAIRS,
	type ComparisonDetail,
	type OverviewComparison,
	type OverviewExperiment,
	type RoundView,
	roundTimeWordsOf,
	type VersionDiff,
} from "@graph-bench/contracts";
import { useMemo, useRef, useState } from "react";
import { countOf } from "../lib/amount-words";
import { useNow } from "../lib/clock";
import { useVersionedRead } from "../lib/versioned-read";
import { calibrationAddressOf } from "./calibration-address";
import { unansweredOf } from "./case-grid";
import { type CaseChoice, CaseList } from "./case-list";
import { CodeDiff } from "./code-diff";
import { ComparisonsRun, SET_WORDS } from "./comparisons-run";
import { CriterionGrid } from "./criterion-grid";
import type { ExperimentPlace } from "./experiment-places";
import { questionsOf } from "./questions";
import { comparisonDetailsOf } from "./result-details";
import { StageSteps } from "./stage";
import { VerdictChip } from "./verdict-chip";
import { dayTimeOf, sinceOf } from "./verdict-figures";
import { Tag } from "./verdict-parts";
import { DecidedTag, placeOf } from "./version-list";

/** What a version can be read against: its newest comparison with each, the original first, then those held back. */
export function sidesOf(
	{ comparisons, versions }: OverviewExperiment,
	version: string,
	shown?: number,
): OverviewComparison[] {
	const original = versions.find((each) => each.original)?.name;
	const own = comparisons.filter(({ b }) => b === version);
	const rank = ({ a, set }: OverviewComparison) =>
		(a === original ? 0 : 2) + (set ? 1 : 0);
	// a wave's comparison a later wave of the same round followed is that side still, never an earlier one of its own
	// (SQ11): the panel moves on to the newest, nothing beside it shows for a moment
	const roundFrom = versions.find((each) => each.name === version)?.round
		?.startedAt;
	const isOfRound = ({ at }: OverviewComparison) =>
		roundFrom !== undefined && at >= roundFrom;
	return own
		.filter((each) => {
			const newest = own.find(({ a, set }) => a === each.a && set === each.set);
			return (
				newest === each ||
				(each.n === shown && !(isOfRound(each) && newest && isOfRound(newest)))
			);
		})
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

/** The round's time (sequential-testing §4.1, #D22): `started 13:41 · 35 min so far`, `judged 14:32 · 51 min`, `quick look
 * 13:49 · 8 min`; a version judged before rounds came in waves, when its comparison started or was judged. */
function RoundTime({
	round,
	comparison,
}: {
	round: RoundView | undefined;
	comparison: ComparisonDetail["comparison"];
}) {
	const now = useNow(60_000);
	const { startedAt, endedAt, quick } = round ?? {};
	if (startedAt)
		return (
			<span className="xp-round-time xp-faint">
				{roundTimeWordsOf(
					{
						startedAt,
						...(endedAt ? { endedAt } : {}),
						...(quick ? { quick } : {}),
					},
					now,
					(at) => sinceOf(at, now),
				)}
			</span>
		);
	return (
		<span className="xp-round-time xp-faint">
			{comparison ? (
				<span title={`The judges were asked on ${dayTimeOf(comparison.at)}`}>
					{/* W-15: a round still judging started then; judged once every judgment is in */}
					{comparison.judgments.done >= comparison.judgments.of
						? "judged"
						: "started"}{" "}
					{sinceOf(comparison.at, Date.now())}
				</span>
			) : (
				"not judged"
			)}
		</span>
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
}) {
	const { experiment, detail, onAddress } = props;
	const { comparison, a, b: name } = detail;
	const [openCode, setOpenCode] = useState<string>();
	const cases = useRef<HTMLDivElement>(null);
	const version = detail.versions.b;
	const openComparison = (n: number) =>
		props.onTurn({ experiment: experiment.n, comparison: n });
	const readable = experiment.versions.flatMap((each) => {
		const place = each.original ? undefined : placeOf(experiment, each);
		return place ? [{ ...each, place }] : [];
	});
	const at = readable.findIndex((each) => each.name === name);
	const sides = sidesOf(experiment, name, comparison?.n);
	const restsOn = comparisonDetailsOf(detail).join("\n") || undefined;
	const isCodeOpen = openCode === name;
	const questions = useMemo(() => questionsOf(detail), [detail]);
	return (
		<>
			<header className="xp-top" data-component="VersionHead" tabIndex={-1}>
				<code title={version && `Commit ${version.commit.slice(0, 7)}`}>
					{name}
				</code>
				{version?.why && <h2>{version.why}</h2>}
				<DecidedTag decided={readable[at]?.decided} />
				<StateTags {...detail} />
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
											...(each.n === comparison?.n && restsOn ? [restsOn] : []),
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
					{comparison ? (
						<ComparisonsRun
							experiment={experiment}
							version={name}
							shown={comparison.n}
							onComparison={openComparison}
						/>
					) : (
						// the place it will have
						<span className="xp-to-come" aria-hidden="true">
							1 comparison ▾
						</span>
					)}
					{experiment.toLabel ? (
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
						// D2-1: the place the pairs to label will have once a version is judged, a draw at its widest: the
						// links never take a line more when they come
						<span className="xp-to-come" aria-hidden="true">
							{CALIBRATION_PAIRS} pairs to label
						</span>
					)}
				</div>
				<span className="xp-links-end">
					{readable[at]?.round && (
						<VerdictChip
							round={readable[at].round}
							version={name}
							confirmationsLeft={experiment.confirmationsLeft}
							halt={readable[at].stage?.halt}
						/>
					)}
					<RoundTime round={readable[at]?.round} comparison={comparison} />
				</span>
			</div>
			{/* W-16: the stage as it stands, running or done, then the table: its result is the table's alone */}
			{readable[at]?.stage && (
				<StageSteps
					stage={readable[at].stage}
					version={name}
					round={readable[at].round}
					confirmationsLeft={experiment.confirmationsLeft}
				/>
			)}
			{isCodeOpen && version && (
				<VersionCode
					experiment={experiment.n}
					version={name}
					commit={version.commit}
				/>
			)}
			<div className="xp-block">
				<CriterionGrid
					detail={detail}
					roundStop={readable[at]?.round?.stopped}
					choice={props.choice}
					onShow={() => intoView(cases.current)}
					{...(comparison?.beside
						? { onBeside: () => openComparison(comparison.beside?.n ?? 0) }
						: {})}
				/>
			</div>
			<div ref={cases}>
				<CaseList
					pairs={detail.pairs}
					cases={detail.cases}
					threads={detail.conversations}
					a={a}
					b={name}
					unanswered={unansweredOf({
						isAsked: comparison !== undefined,
						isHalted: readable[at]?.stage?.halt !== undefined,
					})}
					questions={questions}
					choice={props.choice}
					{...(detail.conversationHeads
						? { conversationHeads: detail.conversationHeads }
						: {})}
					shown={props.pair}
					onPair={props.onPair}
					round={readable[at]?.round}
					heldBack={detail.heldBack}
				/>
			</div>
		</>
	);
}

/** What a side is, in one sentence. */
function sideToldOf(
	{ versions }: OverviewExperiment,
	{ a, set }: OverviewComparison,
): string {
	const isOriginal = versions.some(
		({ name, original }) => original && name === a,
	);
	if (!isOriginal) return `Compared with ${a}, the version it was built on.`;
	return set === "test"
		? "Compared with the original, on the conversations held back."
		: set === "fresh"
			? "Compared with the original, on fresh replays."
			: "Compared with the original.";
}

/** `original`, `original · held back`; one that isn't the newest of its kind says when it was judged. */
const sideWordsOf = (
	sides: readonly OverviewComparison[],
	{ n, a, set, at }: OverviewComparison,
): string =>
	[
		a,
		...(set ? [SET_WORDS[set]] : []),
		...(sides.some((each) => each.a === a && each.set === set && each.n > n)
			? [dayTimeOf(at)]
			: []),
	].join(" · ");
