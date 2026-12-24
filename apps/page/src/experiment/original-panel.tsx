// The original opened: the app as it is, from the experiment's first moment on, with nothing of it there yet, till long after
// a version joined. Its strip, its answers question by question, its cases; what is still empty in the outline of what
// comes there (runs-cases-waves#D8, #D18, #D36).
import {
	type ComparisonDetail,
	noneWordsOf,
	type OverviewComparison,
	type OverviewExperiment,
	type OverviewVersion,
	REPLAYS,
} from "@graph-bench/contracts";
import { useMemo } from "react";
import { isRecordingAt, ORIGINAL_WORDS } from "./before-first-version";
import { type CaseChoice, CaseList } from "./case-list";
import { judgingOf } from "./now-doing";
import { OriginalGrid } from "./original-grid";
import { OriginalSteps } from "./original-steps";
import { mainQuestionOf, questionsOf } from "./questions";
import { Shadow } from "./shadow";
import { isOnEarlierRubric } from "./verdict-figures";
import { CloseButton, Standing } from "./version-panel";

const OriginalHead = (props: {
	original: OverviewVersion;
	/** Judged, or being: two replays of it against each other. */
	comparison: OverviewComparison | undefined;
	isAgainstItself: boolean;
	onClose?: (() => void) | undefined;
}) => (
	<>
		<header className="xp-top" data-component="VersionHead" tabIndex={-1}>
			<code>original</code>
			<h2>{ORIGINAL_WORDS}</h2>
			{props.onClose && (
				<span className="xp-steps">
					<CloseButton what="original" onClose={props.onClose} />
				</span>
			)}
		</header>
		<div className="xp-sub xp-sides">
			<div>{props.isAgainstItself && <span>against itself</span>}</div>
			{props.isAgainstItself && (
				<Standing version={props.original} comparison={props.comparison} />
			)}
		</div>
	</>
);

/** A run at the graph now: its row, before it is a case. */
const PlayingRows = ({ experiment }: { experiment: OverviewExperiment }) =>
	experiment.playing?.now?.map(({ opens }) => (
		<Shadow key={opens} what={`“${opens}”`}>
			· running now
		</Shadow>
	));

/** None played yet, or runs came in and none of them is a case: why. */
function NoCase({ experiment }: { experiment: OverviewExperiment }) {
	const { noCase, phase, playing } = experiment;
	const now = playing?.now?.length;
	const isToCome = phase === "running" && !noCase;
	return (
		<>
			<div className="cases-h">
				<h3>Cases</h3>
				<span className="xp-faint">
					{now ? `${now} running` : !isToCome && noneWordsOf("case", phase)}
				</span>
			</div>
			{noCase && <p className="xp-faint">{noCase.why}</p>}
			{isToCome && !now && (
				<Shadow what="A recorded run of your app">
					comes here, one row each.
				</Shadow>
			)}
		</>
	);
}

export function OriginalPanel(props: {
	experiment: OverviewExperiment;
	original: OverviewVersion;
	/** None while the project has no experiment. */
	detail?: ComparisonDetail;
	choice: CaseChoice;
	pair?: string;
	onPair: (pair: string) => void;
	onClose?: () => void;
}) {
	const { experiment, original, detail, choice } = props;
	const questions = useMemo(() => detail && questionsOf(detail), [detail]);
	return (
		<>
			<OriginalHead
				original={original}
				comparison={experiment.comparisons.find(
					({ n }) => n === detail?.comparison?.n,
				)}
				isAgainstItself={detail?.comparison !== undefined}
				onClose={props.onClose}
			/>
			<OriginalSteps experiment={experiment} original={original} />
			<div className="xp-block">
				{detail && questions?.size ? (
					<OriginalGrid
						detail={detail}
						isJudging={judgingOf(experiment, original.name) === "judging"}
					/>
				) : (
					experiment.phase === "running" && (
						<Shadow what="The rubric">
							comes here: what a good output is held to, such as “does it say
							the date?”
						</Shadow>
					)
				)}
			</div>
			<div>
				{detail?.cases.length && questions ? (
					<CaseList
						pairs={detail.pairs}
						cases={detail.cases}
						threads={detail.conversations}
						playing={experiment.playing?.now?.length}
						replaysToCome={
							experiment.phase === "running" &&
							!isRecordingAt(experiment, Date.now())
								? REPLAYS
								: 0
						}
						a="original"
						b="original"
						disputed={detail.experiment.disputed}
						isOnEarlierRubric={isOnEarlierRubric(detail.comparison)}
						now={experiment.now}
						questions={questions}
						mainQuestion={mainQuestionOf(detail)}
						choice={choice}
						shown={props.pair}
						onPair={props.onPair}
					/>
				) : (
					<NoCase experiment={experiment} />
				)}
				<PlayingRows experiment={experiment} />
			</div>
		</>
	);
}
