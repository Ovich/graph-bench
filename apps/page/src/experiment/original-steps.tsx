// The original's strip: from the app it runs in to the first version, what each step is until it begins
// (runs-cases-waves#D36).
import type {
	AgentServerState,
	OverviewExperiment,
	OverviewVersion,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { countOf } from "../lib/amount-words";
import { Explained } from "../lib/explained";
import { isRunning, isUnhooked } from "../lib/server-running";
import {
	areOriginalReplaysIn,
	budgetAwaited,
	isBeforeFirstVersion,
} from "./before-first-version";
import { useExperimentsInstance } from "./instance-context";
import { casesWithNoRun, NO_RUN, noRunWordsOf } from "./listed-cases";
import { judgingOf } from "./now-doing";
import { OriginalStages, StepToCome } from "./stage";
import { lastWordsOf } from "./verdict-figures";
import { stageOf } from "./version-list";

/** What the bench asks of the original on a case, unless told another number. */
const REPLAYS_WORDS = "each one run again, 3 times";

const StepThere = (props: {
	name: string;
	count: ReactNode;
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

const oneSpelling = (folder: string) =>
	folder.replaceAll("\\", "/").toLowerCase();

/** Whether it is of the experiment's own checkout; each is where several checkouts aren't told apart. */
const isOfIts =
	({ checkout }: OverviewExperiment) =>
	(server: AgentServerState): boolean =>
		!server.checkout ||
		!checkout ||
		oneSpelling(server.checkout.folder) === oneSpelling(checkout);

/** Connected, said of a server that answers alone; else when the app was last seen: a server's last answer, or a run. */
function AppStep({ experiment }: { experiment: OverviewExperiment }) {
	const instance = useExperimentsInstance();
	const { servers: all = [], notAttached = [], status } = instance ?? {};
	const own = all.filter(isOfIts(experiment));
	const servers = own.length ? own : all;
	const running = own.filter(isRunning);
	if (running.some((server) => !isUnhooked(server)))
		return <StepThere name="your app" count="connected" />;
	if (running.length)
		return (
			<StepThere
				name="your app"
				is="away"
				count={
					<Explained says="No run made in it now can fill a case. Ask your agent to start it again with the hook.">
						up, its runs aren't kept
					</Explained>
				}
			/>
		);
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
	const { recorded, everyCase, unnamed } = experiment;
	const open = casesWithNoRun(experiment).length;
	if (unnamed)
		return (
			<StepThere
				name="cases"
				is={unnamed.running ? "now" : "away"}
				count={
					recorded
						? `${recorded} of ${everyCase.length} ${recorded === 1 ? "has" : "have"} a run`
						: countOf(open, "case")
				}
				says={noRunWordsOf(experiment)}
			/>
		);
	if (!recorded)
		return (
			<StepToCome
				name="cases"
				says={
					open
						? `${countOf(open, "case")}, ${NO_RUN}`
						: "inputs to your graph, by name"
				}
			/>
		);
	return open ? (
		<StepThere
			name="cases"
			is="away"
			count={`${recorded} of ${everyCase.length} ${recorded === 1 ? "has" : "have"} a run`}
		/>
	) : (
		<StepThere name="cases" count={`${recorded} with a run`} />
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
			app={<AppStep experiment={experiment} />}
			cases={<CasesStep experiment={experiment} />}
			toCome={{
				replays: waitsForBudget ?? REPLAYS_WORDS,
				judging:
					areOriginalReplaysIn(experiment) && !questions.length
						? "waits for the rubric"
						: "against itself, for the noise band",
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
