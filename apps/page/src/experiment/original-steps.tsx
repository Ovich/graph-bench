// The original's strip: from the app it runs in to the first version, what each step is until it begins
// (runs-cases-waves#D36).
import type {
	InstanceState,
	OverviewExperiment,
	OverviewVersion,
} from "@graph-bench/contracts";
import {
	areOriginalReplaysIn,
	budgetAwaited,
	isBeforeFirstVersion,
} from "./before-first-version";
import { useExperimentsInstance } from "./instance-context";
import { judgingOf } from "./now-doing";
import { OriginalStages, StepToCome } from "./stage";
import { lastWordsOf } from "./verdict-figures";
import { stageOf } from "./version-list";

/** What the bench asks of the original on a case, unless told another number. */
const REPLAYS_WORDS = "each one run again, 3 times";

const StepThere = (props: {
	name: string;
	count: string;
	says?: string;
	/** Done where it is neither. */
	is?: "now" | "away";
}) => (
	<div className={props.is ?? "done"}>
		<b>{props.name}</b>
		<span className="count">
			{props.count}
			{props.says && <span className="stage-time">{props.says}</span>}
		</span>
		<i />
	</div>
);

/** Connected, said of a server that answers alone; else when the app was last seen: a server's last answer, or a run. */
function AppStep({ instance }: { instance: InstanceState | null }) {
	const { servers = [], notAttached = [], status } = instance ?? {};
	if (servers.some(({ up }) => up))
		return <StepThere name="your app" count="connected" />;
	const last = [
		...[...notAttached, ...servers.flatMap(({ graphs }) => graphs)].map(
			({ lastRunAt = "" }) => lastRunAt,
		),
		...servers.map(({ url }) => status?.servers[url]?.lastSeenAt ?? ""),
	]
		.sort()
		.at(-1);
	const seen = last && lastWordsOf(last, Date.now());
	return seen ? (
		<StepThere
			name="your app"
			is="away"
			count={`last seen ${seen}${/ (min|h)$/.test(seen) ? " ago" : ""}`}
		/>
	) : (
		<StepToCome name="your app" says="not seen yet" />
	);
}

function CasesStep({ experiment }: { experiment: OverviewExperiment }) {
	const { recorded, playing } = experiment;
	const now = playing?.now?.length;
	if (!recorded && !now)
		return <StepToCome name="cases" says="recorded runs of your app" />;
	return (
		<StepThere
			name="cases"
			count={`${recorded} recorded`}
			{...(now ? { is: "now", says: `${now} running` } : {})}
		/>
	);
}

export function OriginalSteps(props: {
	experiment: OverviewExperiment;
	original?: OverviewVersion | undefined;
}) {
	const { experiment, original } = props;
	const { questions, yourTurn, nextToCome } = experiment;
	const waitsForBudget =
		yourTurn?.kind === "budget" ? "waits for a budget" : undefined;
	return (
		<OriginalStages
			stage={original && stageOf(original)}
			isAtRest={!original?.progress}
			isJudgeAwaited={
				judgingOf(experiment, "original") === "waiting for a judge"
			}
			app={<AppStep instance={useExperimentsInstance()} />}
			cases={<CasesStep experiment={experiment} />}
			toCome={{
				replays: waitsForBudget ?? REPLAYS_WORDS,
				judging:
					areOriginalReplaysIn(experiment) && !questions.length
						? "waits for the rubric"
						: "is each output good?",
			}}
			replaysWaitFor={
				areOriginalReplaysIn(experiment) ? undefined : waitsForBudget
			}
			next={
				isBeforeFirstVersion(experiment) &&
				experiment.phase === "running" && (
					<StepToCome
						name={nextToCome ?? "v1"}
						says={
							budgetAwaited(experiment)
								? "waits for a budget"
								: nextToCome && questions.length
									? "comes next"
									: "one change, on the same cases"
						}
					/>
				)
			}
		/>
	);
}
