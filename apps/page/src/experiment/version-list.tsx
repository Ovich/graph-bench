// An experiment's versions, the left panel: a version's words on the left (its result, a mark a criterion, on how many cases, what
// it changed, what became of it), one chart of them all on the right (version-chart). The one shown stands beside it; one being
// replayed says how far it is. Before any version the original
// stands there alone, what comes next over it once it is known (runs-cases-waves#D18).
import {
	decisionWords,
	type ExperimentStage,
	judgedTakenOutWords,
	noneWordsOf,
	type OverviewExperiment,
	type OverviewVerdict,
	type OverviewVersion,
	type RubricCriterion,
} from "@graph-bench/contracts";
import { useState } from "react";
import { countOf, dollarsOf } from "../lib/amount-words";
import { DataGrid, type GridColumn, type GridGroup } from "../lib/data-grid";
import { Live } from "../lib/pulse";
import {
	budgetAwaited,
	isBeforeFirstVersion,
	NO_EXPERIMENT,
	originalWordsOf,
} from "./before-first-version";
import { CaseCover, casesIn, inWorkWords, standsWords } from "./case-cover";
import { everyVersionOf } from "./every-version";
import type { ExperimentPlace } from "./experiment-places";
import { listedWordsOf, standsOnRuns } from "./listed-cases";
import { workIn } from "./now-doing";
import { goingOnIn, YourTurn } from "./now-line";
import { Rubric } from "./question-grid";
import { decidingOf } from "./questions";
import { Shadow } from "./shadow";
import { StageTrack } from "./stage";
import { stepOf } from "./steps";
import { type ResultTone, resultOf, toldOf } from "./verdict-figures";
import { Tag } from "./verdict-parts";
import {
	ChartHead,
	chartedOf,
	criteriaOf,
	isAnswered,
	OnChart,
	ResultMarks,
} from "./version-chart";

type Decided = NonNullable<OverviewVersion["decided"]>;

const TONES: Record<Decided["kind"], "ok" | "err" | "plain"> = {
	confirmed: "ok",
	"not confirmed": "err",
	"can't tell": "plain",
};

/** What became of a version, its reason in the tooltip. */
export function DecidedTag({ decided }: { decided?: Decided }) {
	if (!decided) return null;
	const { kind, reason } = decided;
	return (
		<Tag tone={TONES[kind]} title={reason}>
			{decisionWords(kind)}
		</Tag>
	);
}

/** Where a version opens: on the new rubric while it is judged on it, else on its final check, whatever that came to, else on its result, which stays while a new wave is at work; on its replays
 * while nothing of it is judged and no judge is at work on it (D4-5); nowhere with none of them. */
export function placeOf(
	{ n: experiment, comparisons }: OverviewExperiment,
	{
		name,
		original,
		judgedAnew,
		confirmation,
		confirming,
		result,
		unjudged,
		isStoppedEarly,
		progress,
	}: OverviewVersion,
): ExperimentPlace | undefined {
	// the original is read by itself, on its own replays (runs-cases-waves#D8)
	if (original || (unjudged && progress?.doing !== "judging"))
		return { experiment, version: name };
	if (confirming && judgedAnew === undefined)
		return { experiment, version: name, isConfirming: true };
	const comparison =
		judgedAnew ??
		confirmation ??
		result ??
		comparisons.find(({ b }) => b === name)?.n;
	if (comparison !== undefined) return { experiment, comparison };
	return unjudged || isStoppedEarly ? { experiment, version: name } : undefined;
}

/** Where an experiment opens from the list: at its newest version there is something to read of, the original before any. */
export const openingPlaceOf = (
	experiment: OverviewExperiment,
): ExperimentPlace =>
	experiment.versions
		.map((version) => placeOf(experiment, version))
		.findLast((place) => place !== undefined) ?? { experiment: experiment.n };

/** What a version's result says, question by question; none before it has one. */
const resultVerdictsOf = (
	{ comparisons }: OverviewExperiment,
	{ result }: OverviewVersion,
) => comparisons.find(({ n }) => n === result)?.verdicts ?? [];

const isJudging = ({ progress }: OverviewVersion) =>
	progress?.doing === "judging";

/** With its judges and none of its replays judged on every criterion yet: one criterion's answers are no result of it. What
 * an earlier rubric gave stays, said so. */
const isNoReplayJudged = ({ stage, earlierQuestions }: OverviewVersion) =>
	stage?.at === 3 && stage.done === 0 && !earlierQuestions;

/** What a version changed, and what became of it; the original, what it is. */
function WhatChanged({ version }: { version: OverviewVersion }) {
	if (version.original)
		return <span className="xp-faint">{originalWordsOf(version)}</span>;
	return (
		<span className="xp-what">
			<span className="version-why">{version.why}</span>
			{version.against && <small>against {version.against}</small>}
			<DecidedTag decided={version.decided} />
		</span>
	);
}

interface Word {
	words: string;
	tone: ResultTone;
	title?: string;
}

/** Its result in one word on a criterion, the one that decides unless said, from its first case judged on, however few
 * (runs-cases-waves#D43). It stays while more of its cases run. */
function wordOf(
	{ experiment, version }: Shown,
	charted?: RubricCriterion,
): Word | undefined {
	if (version.original) return undefined;
	const plain = (words: string): Word => ({ words, tone: "plain" });
	if (version.isStoppedEarly)
		return {
			...plain("stopped"),
			title: "Stopped before it had a result: it counts in nothing",
		};
	const verdicts = resultVerdictsOf(experiment, version);
	const verdict = charted
		? verdicts.find(({ reading }) => reading === charted.name)
		: decidingOf(verdicts);
	const isWaiting =
		(verdict ? !isAnswered(verdict) : !verdicts.length) ||
		isNoReplayJudged(version);
	if (isWaiting) {
		if (isJudging(version)) return plain("· judging");
		return !version.progress && (version.unjudged || verdict)
			? plain("· not judged")
			: undefined;
	}
	if (!verdict) return plain("· not asked");
	const { word, mark, tone } = resultOf(verdict);
	return {
		words: [mark, word].filter(Boolean).join(" "),
		tone,
		title: [
			toldOf(verdict),
			...(version.judgedTakenOut?.length
				? [judgedTakenOutWords(version.judgedTakenOut)]
				: []),
		].join("\n"),
	};
}

export function ResultWord(shown: Shown) {
	const word = wordOf(shown);
	return word ? (
		<Tag tone={word.tone} {...(word.title ? { title: word.title } : {})}>
			{word.words}
		</Tag>
	) : null;
}

/** `5 of 16 replayed` while replays are to come, `5 of 16 judged` while judges are at work, `16 of 16` at rest, as its column's
 * head says it; each stand in its tooltip. */
function CasesTold({
	version,
	everyCase,
}: {
	version: OverviewVersion;
	everyCase: OverviewExperiment["everyCase"];
}) {
	// its row is as high before any stand is known
	if (!version.stands) return <span className="cases-tried" />;
	const stands = standsOnRuns(version.stands, everyCase);
	const inWork = version.progress && inWorkWords(stands);
	const [count, ...did] = inWork
		? (inWork.isReplaying ? inWork.replayed : inWork.judged).split(" ")
		: [casesIn(stands, "judged")];
	return (
		<span className="cases-tried" title={standsWords(stands, version.name)}>
			{[count, "of", stands.length, ...did].join(" ")}
		</span>
	);
}

/** A version's words, over two lines however far it is: nothing moves as its results come in. */
function VersionSays(
	props: Shown & {
		criteria: readonly RubricCriterion[];
		charted: RubricCriterion | undefined;
	},
) {
	const { experiment, version, criteria, charted } = props;
	const word = wordOf(props, charted);
	const verdicts =
		version.original || (isNoReplayJudged(version) && !version.isStoppedEarly)
			? []
			: resultVerdictsOf(experiment, version).filter(isAnswered);
	return (
		<span
			className={`version-says${version.earlierQuestions ? " earlier" : ""}${version.isStoppedEarly ? " stopped-early" : ""}`}
		>
			<span className="version-line">
				<code title={`Commit ${version.commit.slice(0, 7)}`}>
					{version.name}
				</code>
				{isHalted(version) && !version.isStoppedEarly ? (
					atWork(version)
				) : (
					<>
						{word && (
							<span className={word.tone} title={word.title}>
								{word.words}
							</span>
						)}
						<ResultMarks
							criteria={criteria}
							charted={charted}
							verdicts={verdicts}
						/>
						<CasesTold version={version} everyCase={experiment.everyCase} />
					</>
				)}
			</span>
			<WhatChanged version={version} />
		</span>
	);
}

/** The original before a first version, under its name: its cases, and what the head's line says goes on, in short. */
function OriginalSays({ experiment, version }: Shown) {
	const { everyCase } = experiment;
	const goingOn = goingOnIn(experiment);
	const stands = version.stands ?? everyCase.map(() => "not tried" as const);
	return (
		<span className="original-says" data-component="OriginalSays">
			{stands.length > 0 && (
				<CaseCover version="original" stands={stands} cases={everyCase} />
			)}
			{goingOn.since && <Live />}
			{goingOn.isYourTurn && !goingOn.turnOf && <YourTurn />}
			<b>{goingOn.row}</b>
		</span>
	);
}

/** What comes after the original: its place, and what it waits for. */
const ToCome = ({ experiment }: Pick<Shown, "experiment">) =>
	budgetAwaited(experiment) ? (
		<span className="original-says">
			<YourTurn />
			<b>waits for a budget</b>
		</span>
	) : (
		<span className="xp-faint">comes next</span>
	);

interface Shown {
	experiment: OverviewExperiment;
	version: OverviewVersion;
}

/** The original before a first version, over what goes on. */
const VersionName = ({ version }: Pick<Shown, "version">) => (
	<span className="version-name">
		<code title={`Commit ${version.commit.slice(0, 7)}`}>{version.name}</code>
		<WhatChanged version={version} />
	</span>
);

/** The chart is as wide as it reads well, the words have the rest; in a narrow list they give way together. */
const SAYS = { fills: true, width: 290, least: 160, givesWay: 1 };
const CHART = { fills: true, width: 172, least: 92, most: 260, givesWay: 1 };

export const versionColumnsOf = (
	experiment: OverviewExperiment,
	/** The criterion chosen for the chart; none, the one that decides. */
	chosen?: string,
	onChart: (name: string) => void = () => {},
): GridColumn<OverviewVersion>[] => {
	const criteria = criteriaOf(experiment);
	const charted = chartedOf(experiment, chosen);
	const saysOf = (version: OverviewVersion) => (
		<VersionSays
			experiment={experiment}
			version={version}
			criteria={criteria}
			charted={charted}
		/>
	);
	// with nothing to compare, no result is waited for
	if (isBeforeFirstVersion(experiment))
		return [
			{
				key: "says",
				fills: true,
				cell: (version) =>
					version.isStoppedEarly ? (
						saysOf(version)
					) : (
						<OriginalSays experiment={experiment} version={version} />
					),
			},
		];
	const shownIn = (verdicts: readonly OverviewVerdict[]) =>
		verdicts.find(({ reading }) => reading === charted?.name);
	return [
		{
			key: "version",
			head: (
				<span className="versions-head">
					<span>Version</span> <span>cases judged</span>
				</span>
			),
			...SAYS,
			cell: saysOf,
		},
		{
			key: "chart",
			head: (
				<ChartHead criteria={criteria} charted={charted} onChart={onChart} />
			),
			...CHART,
			cell: (version) => (
				<OnChart
					charted={charted}
					isOriginal={version.original}
					verdict={shownIn(
						version.original
							? (version.itself ?? [])
							: resultVerdictsOf(experiment, version),
					)}
				/>
			),
		},
	];
};

/** A version's state in tags, beside its name: what became of it, how far it is, that no judge was asked. */
export const VersionTags = ({ version }: { version: OverviewVersion }) => (
	<>
		<DecidedTag decided={version.decided} />
		{atWork(version) ??
			(version.unjudged && <span className="xp-faint">not judged</span>)}
	</>
);

/** Where a version stands: stopped there, also while another one's line is at work. */
export const stageOf = ({
	stage,
	stopped,
}: OverviewVersion): ExperimentStage | undefined =>
	stage && stopped && !stage.halt
		? { ...stage, halt: { cause: stopped.words, who: "agent", at: stopped.at } }
		: stage;

/** Its replays come in, or its line stopped: how far it is stands where its result would. */
const isBeforeResult = (version: OverviewVersion) =>
	stageOf(version)?.halt !== undefined ||
	(version.progress !== undefined && !isJudging(version));

/** Its line stopped: what stopped it stands where its result would. */
const isHalted = (version: OverviewVersion) =>
	stageOf(version)?.halt !== undefined;

const atWork = (version: OverviewVersion) => {
	const stage = stageOf(version);
	return stage && isBeforeResult(version) ? (
		<StageTrack stage={stage} stoppedWords={version.stopped?.words} />
	) : undefined;
};

/** The newest versions listed before the rest wait behind "+n earlier". */
const NEWEST = 10;

/** Those listed, newest first: the newest, any confirmed, the one open and the original, wherever they stand; how many wait. */
export function versionsListed(
	versions: readonly OverviewVersion[],
	shown?: string,
): { listed: OverviewVersion[]; earlier: number } {
	const newest = versions.filter((each) => !each.original).slice(-NEWEST);
	const listed = versions
		.filter(
			(each) =>
				each.original ||
				newest.includes(each) ||
				each.name === shown ||
				each.decided?.kind === "confirmed",
		)
		.reverse();
	return { listed, earlier: versions.length - listed.length };
}

/** The row the next version will take, over the original, until it joins: a name and nothing to open. */
const versionToCome = (name: string): OverviewVersion => ({
	name,
	original: false,
	commit: "",
});

/** Newest first, those judged on the rubric as it was apart, said once over them; what all are compared with last. */
function groupedOf(
	versions: readonly OverviewVersion[],
): GridGroup<OverviewVersion>[] {
	const newest = versions.findIndex((each) => each.earlierQuestions);
	if (newest < 0) return [{ rows: versions }];
	// one stopped was judged on none: it keeps its place in the order
	const isEarlier = (each: OverviewVersion, at: number) =>
		each.earlierQuestions === true ||
		(each.isStoppedEarly === true && at > newest);
	const earlier = versions.filter(isEarlier);
	const isNow = (each: OverviewVersion, at: number) =>
		!isEarlier(each, at) && !each.original;
	return [
		{ rows: versions.filter(isNow) },
		{ name: "On an earlier rubric", rows: earlier },
		{
			name: "Compared with",
			rows: versions.filter(({ original }) => original),
		},
	];
}

export function VersionList(props: {
	experiment: OverviewExperiment;
	shown?: string;
	onPlace: (place: ExperimentPlace) => void;
	/** The one open pressed again. */
	onShown: () => void;
}) {
	const { experiment } = props;
	const [isAll, setAll] = useState(false);
	const [chosen, setChosen] = useState<string>();
	// what a version is measured by is there first
	const nextToCome = experiment.questions.length
		? experiment.nextToCome
		: undefined;
	const every = everyVersionOf(experiment);
	const { listed, earlier } = versionsListed(every, props.shown);
	const rows = isAll ? [...every].reverse() : listed;
	return (
		<div className="version-list">
			<DataGrid
				component="VersionList"
				label="versions"
				columns={versionColumnsOf(experiment, chosen, setChosen)}
				groups={groupedOf(
					nextToCome ? [versionToCome(nextToCome), ...rows] : rows,
				)}
				keyOf={({ name }) => name}
				rowOf={(version) => {
					if (version.name === nextToCome)
						return {
							testId: `version-${nextToCome}`,
							isToCome: true,
							over: (
								<span className="version-name">
									<code>{nextToCome}</code>
									<span className="xp-mute">one change, on the same cases</span>
								</span>
							),
							across: {
								from: "says",
								to: "says",
								says: <ToCome experiment={experiment} />,
							},
						};
					const place = placeOf(experiment, version);
					return {
						testId: `version-${version.name}`,
						isShown: version.name === props.shown,
						...(isBeforeFirstVersion(experiment) && !version.isStoppedEarly
							? { over: <VersionName version={version} /> }
							: {}),
						...(place
							? {
									onOpen: () =>
										version.name === props.shown
											? props.onShown()
											: props.onPlace(place),
								}
							: {}),
					};
				}}
			/>
			{earlier > 0 && (
				<button
					type="button"
					className="xp-link xp-earlier"
					aria-expanded={isAll}
					onClick={() => setAll(!isAll)}
				>
					{isAll ? "fewer" : `+${earlier} earlier`}
				</button>
			)}
		</div>
	);
}

/** `12 cases`: those with a run, and how many wait for one; `no case yet` before any is listed. On how many each version ran its own row says. At its
 * head and in the list of experiments. */
export const casesWordsOf = (experiment: OverviewExperiment): string =>
	experiment.recorded || experiment.everyCase.length
		? listedWordsOf(experiment)
		: noneWordsOf("case", experiment.phase);

/** The panel: what the experiment asks, its key figures, its versions. */
export function VersionsPanel(props: {
	experiment: OverviewExperiment;
	shown?: string;
	onPlace: (place: ExperimentPlace) => void;
	onShown: () => void;
}) {
	const { experiment } = props;
	const [isAsking, setAsking] = useState(false);
	const { step, final } = experiment;
	const tried = experiment.versions.filter((each) => !each.original).length;
	const stopped = experiment.stoppedEarly?.length ?? 0;
	const isFirst = isBeforeFirstVersion(experiment);
	return (
		<>
			<header className="xp-top" data-component="ExperimentHead" tabIndex={-1}>
				<h1>
					{experiment.question || (
						<Shadow what="What should get better comes here" />
					)}
				</h1>
			</header>
			<div className="xp-sub xp-facts">
				{workIn(experiment) && !isFirst ? (
					<span className="xp-running">
						<Live />
						running
					</span>
				) : (
					experiment.ended === "finished" && (
						<span className="xp-faint">{experiment.ended}</span>
					)
				)}
				{step && (
					<code title={step}>
						{[stepOf(step), final !== step && stepOf(final)]
							.filter(Boolean)
							.join(" → ")}
					</code>
				)}
				{isFirst ? (
					experiment !== NO_EXPERIMENT && (
						<span>{listedWordsOf(experiment)}</span>
					)
				) : (
					<>
						<span>
							{countOf(tried, "version")}
							{stopped > 0 && `, ${stopped} stopped`}
						</span>
						<span>{casesWordsOf(experiment)}</span>
						<span title="What all replays of this experiment cost, those before the project had a budget too">
							{dollarsOf(experiment.spent)}
						</span>
					</>
				)}
				{experiment.questions.length > 0 ? (
					<button
						type="button"
						className="xp-link"
						aria-expanded={isAsking}
						onClick={() => setAsking(!isAsking)}
					>
						Rubric
					</button>
				) : (
					!isFirst && <span>{noneWordsOf("rubric", experiment.phase)}</span>
				)}
			</div>
			{isAsking && (
				<Rubric
					questions={experiment.questions}
					earlier={experiment.earlierRubrics}
					steps={{
						workOn: step,
						...(final ? { final } : {}),
					}}
				/>
			)}
			<VersionList
				experiment={experiment}
				shown={props.shown}
				onPlace={props.onPlace}
				onShown={props.onShown}
			/>
		</>
	);
}
