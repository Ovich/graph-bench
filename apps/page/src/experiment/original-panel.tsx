// The original opened: the app as it is, from the experiment's first moment on, with nothing of it there yet, till long after
// a version joined. Its strip, its answers question by question, its cases; what is still empty in the outline of what
// comes there (runs-cases-waves#D8, #D18, #D36).
import {
	type ComparisonDetail,
	noneWordsOf,
	type OverviewComparison,
	type OverviewExperiment,
	type OverviewVersion,
} from "@graph-bench/contracts";
import { useMemo, useRef } from "react";
import { countOf } from "../lib/amount-words";
import { originalWordsOf } from "./before-first-version";
import { type CaseChoice, CaseList } from "./case-list";
import { OriginalGrid } from "./original-grid";
import { OriginalSteps } from "./original-steps";
import { mainQuestionOf, questionsOf } from "./questions";
import { Shadow } from "./shadow";
import { PartlyWords } from "./version-list";
import { CloseButton, Standing, unansweredIn } from "./version-panel";
import { showWave } from "./wave-band";

const OriginalHead = (props: {
	experiment: OverviewExperiment;
	original: OverviewVersion;
	/** Judged, or being: two replays of it against each other. */
	comparison: OverviewComparison | undefined;
	isAgainstItself: boolean;
	onClose?: (() => void) | undefined;
}) => (
	<>
		<header className="xp-top" data-component="VersionHead" tabIndex={-1}>
			<code>original</code>
			<h2>{originalWordsOf(props.experiment)}</h2>
			<PartlyWords version={props.original} />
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

/** A conversation at the graph now: its row, before it is a case. */
const PlayingRows = ({ experiment }: { experiment: OverviewExperiment }) =>
	experiment.playing?.now?.map(({ opens, turns }) => (
		<Shadow key={opens} what={`“${opens}”`}>
			· being played · {countOf(turns, "turn")} so far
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
					{now
						? `${now} being played`
						: !isToCome && noneWordsOf("case", phase)}
				</span>
			</div>
			{noCase && <p className="xp-faint">{noCase.why}</p>}
			{isToCome && !now && (
				<Shadow what="A conversation from your app">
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
	const cases = useRef<HTMLDivElement>(null);
	const questions = useMemo(() => detail && questionsOf(detail), [detail]);
	return (
		<>
			<OriginalHead
				experiment={experiment}
				original={original}
				comparison={experiment.comparisons.find(
					({ n }) => n === detail?.comparison?.n,
				)}
				isAgainstItself={detail?.comparison !== undefined}
				onClose={props.onClose}
			/>
			<OriginalSteps
				experiment={experiment}
				original={original}
				onWave={(n) => showWave(cases.current, n)}
			/>
			<div className="xp-block">
				{detail && questions?.size ? (
					<OriginalGrid
						detail={detail}
						isJudging={original.progress?.doing === "judging"}
					/>
				) : (
					experiment.phase === "running" && (
						<Shadow what="The questions to judge by">
							come here, such as “does it say the date?”
						</Shadow>
					)
				)}
			</div>
			<div ref={cases}>
				{detail?.cases.length && questions ? (
					<CaseList
						pairs={detail.pairs}
						cases={detail.cases}
						threads={detail.conversations}
						isEnded={experiment.phase !== "running"}
						inRound={original.inRound}
						playing={experiment.playing?.now?.length}
						a="original"
						b="original"
						disputed={detail.experiment.disputed}
						unanswered={unansweredIn(experiment, detail)}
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
