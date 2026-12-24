// The original's strip: from the app it runs in to the first version, what each step is until it begins
// (runs-cases-waves#D36).
import type {
	InstanceState,
	OverviewExperiment,
	OverviewVersion,
} from "@graph-bench/contracts";
import {
	areOriginalReplaysIn,
	isBeforeFirstVersion,
} from "./before-first-version";
import { useExperimentsInstance } from "./instance-context";
import { OriginalStages, StepToCome } from "./stage";
import { lastWordsOf } from "./verdict-figures";
import { stageOf } from "./version-list";

/** What the bench asks of the original on a case, unless told another number. */
const REPLAYS_WORDS = "each one run again, 3 times";

const StepThere = (props: {
	name: string;
	count: string;
	says?: string;
	isNow?: boolean;
}) => (
	<div className={props.isNow ? "now" : "done"}>
		<b>{props.name}</b>
		<span className="count">
			{props.count}
			{props.says && <span className="stage-time">{props.says}</span>}
		</span>
		<i />
	</div>
);

/** Connected, said of a server that answers alone; an app without one, by when it was last seen. */
function AppStep({ instance }: { instance: InstanceState | null }) {
	const { servers = [], notAttached = [] } = instance ?? {};
	if (servers.some(({ up }) => up))
		return <StepThere name="your app" count="connected" />;
	const last = [...notAttached, ...servers.flatMap(({ graphs }) => graphs)]
		.map(({ lastRunAt = "" }) => lastRunAt)
		.sort()
		.at(-1);
	const seen = last && lastWordsOf(last, Date.now());
	return seen ? (
		<StepThere
			name="your app"
			count={`last seen: ${seen}${/ (min|h)$/.test(seen) ? " ago" : ""}`}
		/>
	) : (
		<StepToCome name="your app" says="not seen yet" />
	);
}

function ConversationsStep({ experiment }: { experiment: OverviewExperiment }) {
	const { recorded, playing } = experiment;
	const now = playing?.now?.length;
	if (!recorded && !now)
		return (
			<StepToCome
				name="conversations"
				says="from your app, by you or your agent"
			/>
		);
	return (
		<StepThere
			name="conversations"
			count={`${recorded} recorded`}
			{...(now ? { isNow: true, says: `${now} being played` } : {})}
		/>
	);
}

export function OriginalSteps(props: {
	experiment: OverviewExperiment;
	original?: OverviewVersion | undefined;
	onWave: (n: number) => void;
}) {
	const { experiment, original, onWave } = props;
	const { questions, yourTurn, nextToCome } = experiment;
	return (
		<OriginalStages
			stage={original && stageOf(original)}
			isAtRest={!original?.progress}
			app={<AppStep instance={useExperimentsInstance()} />}
			conversations={<ConversationsStep experiment={experiment} />}
			toCome={{
				replays:
					yourTurn?.kind === "budget" ? "waits for a budget" : REPLAYS_WORDS,
				judging:
					areOriginalReplaysIn(experiment) && !questions.length
						? "waits for the questions"
						: "is each answer good?",
			}}
			next={
				isBeforeFirstVersion(experiment) &&
				experiment.phase === "running" && (
					<StepToCome
						name={nextToCome ?? "v1"}
						says={
							nextToCome && questions.length
								? "comes next"
								: "one change, on the same cases"
						}
					/>
				)
			}
			onWave={onWave}
		/>
	);
}
