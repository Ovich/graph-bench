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
import { useMemo, useRef } from "react";
import { originalWordsOf } from "./before-first-version";
import { type CaseChoice, CaseList } from "./case-list";
import { NoiseBandWord } from "./interval-tips";
import { casesWithNoRun } from "./listed-cases";
import { judgingOf } from "./now-doing";
import { OriginalGrid } from "./original-grid";
import { OriginalSteps } from "./original-steps";
import { mainQuestionOf, numbersOf, questionsOf } from "./questions";
import { Shadow } from "./shadow";
import { isOnEarlierRubric } from "./verdict-figures";
import { CloseButton, intoView, Standing } from "./version-panel";

const OriginalHead = (props: {
	original: OverviewVersion;
	/** Judged, or being: two replays of it against each other. */
	comparison: OverviewComparison | undefined;
	isAgainstItself: boolean;
	/** A criterion of it is met or not, each replay by itself. */
	hasYesOrNo: boolean;
	onClose?: (() => void) | undefined;
}) => (
	<>
		<header className="xp-top" data-component="VersionHead" tabIndex={-1}>
			<code>original</code>
			<h2>{originalWordsOf(props.original)}</h2>
			{props.onClose && (
				<span className="xp-steps">
					<CloseButton what="original" onClose={props.onClose} />
				</span>
			)}
		</header>
		<div className="xp-sub xp-sides">
			<div>
				{(props.isAgainstItself || props.original.stage) && (
					<span>
						Against itself: gives the <NoiseBandWord />
						{props.hasYesOrNo && ", and how often each criterion holds"}.
					</span>
				)}
			</div>
			{props.isAgainstItself && (
				<Standing version={props.original} comparison={props.comparison} />
			)}
		</div>
	</>
);

/** Its list is empty. */
function NoCase({ phase }: Pick<OverviewExperiment, "phase">) {
	const isToCome = phase === "running";
	return (
		<>
			<div className="cases-h">
				<h3>Cases</h3>
				<span className="xp-faint">
					{!isToCome && noneWordsOf("case", phase)}
				</span>
			</div>
			{isToCome && (
				<Shadow what="The cases">
					come here, one row each: the inputs to your graph, by name.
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
	const cases = useRef<HTMLDivElement>(null);
	return (
		<>
			<OriginalHead
				original={original}
				comparison={experiment.comparisons.find(
					({ n }) => n === detail?.comparison?.n,
				)}
				isAgainstItself={detail?.comparison !== undefined}
				hasYesOrNo={[...(questions?.values() ?? [])].some(
					({ grader }) => grader === "yes or no" || grader === "programmatic",
				)}
				onClose={props.onClose}
			/>
			<OriginalSteps experiment={experiment} original={original} />
			<div className="xp-block">
				{detail && questions?.size ? (
					<OriginalGrid
						detail={detail}
						isJudging={judgingOf(experiment, original.name) === "judging"}
						onCases={() => {
							choice.onFilter({ all: true });
							intoView(cases.current);
						}}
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
			<div ref={cases}>
				{detail &&
				questions &&
				(detail.cases.length || experiment.everyCase.length) ? (
					<CaseList
						pairs={detail.pairs}
						cases={detail.cases}
						threads={detail.conversations}
						inRound={original.inRound}
						stands={original.stands}
						replaysIn={original.replaysIn}
						everyCase={experiment.everyCase}
						unnamed={experiment.unnamed}
						numbers={numbersOf(detail)}
						replaysToCome={
							experiment.phase === "running" &&
							!casesWithNoRun(experiment).length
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
					<NoCase phase={experiment.phase} />
				)}
			</div>
		</>
	);
}
