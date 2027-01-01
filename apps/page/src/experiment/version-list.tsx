// An experiment's versions, the left panel: a version's words on the left (what it came to against which version, on how many
// cases, what it changed, what became of it), one chart of them all on the right (version-chart). The one shown stands beside it; one being
// replayed says how far it is. Before any version the original
// stands there alone, what comes next over it once it is known (runs-cases-waves#D18).
import {
	decisionWords,
	type ExperimentListed,
	type ExperimentStage,
	judgedTakenOutWords,
	noneWordsOf,
	type OverviewExperiment,
	type OverviewVerdict,
	type OverviewVersion,
} from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { countOf, dollarsOf } from "../lib/amount-words";
import { DataGrid, type GridColumn, type GridGroup } from "../lib/data-grid";
import { Live, Pulse } from "../lib/pulse";
import {
	budgetAwaited,
	isBeforeFirstVersion,
	isRehearsal,
	NO_EXPERIMENT,
	originalWordsOf,
} from "./before-first-version";
import { CaseCover, casesIn, inWorkWords, standsWords } from "./case-cover";
import { everyVersionOf } from "./every-version";
import type { ExperimentPlace } from "./experiment-places";
import { listedWordsOf, standsOnRuns } from "./listed-cases";
import { workIn } from "./now-doing";
import { goingOnIn, REHEARSAL, YourTurn } from "./now-line";
import { Rubric } from "./question-grid";
import { Shadow } from "./shadow";
import { StageTrack } from "./stage";
import { stepOf } from "./steps";
import { overallOf, type ResultTone, toldOf } from "./verdict-figures";
import { Tag } from "./verdict-parts";
import { ChartHead, OnChart } from "./version-chart";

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
	{
		n: experiment,
		comparisons,
	}: Pick<OverviewExperiment, "n"> & Pick<ExperimentListed, "comparisons">,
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
	}: Omit<ExperimentListed["versions"][number], "confirming"> &
		Pick<OverviewVersion, "confirming" | "isStoppedEarly">,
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
	experiment: Pick<ExperimentListed, "n" | "comparisons" | "versions">,
): ExperimentPlace =>
	experiment.versions
		.map((version) => placeOf(experiment, version))
		.findLast((place) => place !== undefined) ?? { experiment: experiment.n };

/** What a version's result says, question by question; none before it has one. */
const resultVerdictsOf = (
	{ comparisons }: OverviewExperiment,
	{ result }: OverviewVersion,
) => comparisons.find(({ n }) => n === result)?.verdicts ?? [];

/** One worked on is on the rubric in force from its line's start, whatever it was judged on before: it stands among those of
 * that rubric and is told by what its judges answer now. Its final check says nothing of it. */
const asWorkedOn = (version: OverviewVersion): OverviewVersion => {
	const { earlierQuestions, result: _, ...its } = version;
	return earlierQuestions && version.progress && version.stage?.at !== 4
		? {
				...its,
				...(version.judgedAnew === undefined
					? {}
					: { result: version.judgedAnew }),
			}
		: version;
};

const isJudging = ({ progress }: OverviewVersion) =>
	progress?.doing === "judging";

/** With its judges and none of its replays judged on every criterion yet: one criterion's answers are no result of it. What
 * an earlier rubric gave stays, said so. */
const isNoReplayJudged = ({ stage, earlierQuestions }: OverviewVersion) =>
	stage?.at === 3 && stage.done === 0 && !earlierQuestions;

/** The verdicts its row is told by; none before a replay is judged on every criterion. One stopped keeps what it had. */
const toldBy = ({ experiment, version }: Shown): OverviewVerdict[] =>
	version.original || (isNoReplayJudged(version) && !version.isStoppedEarly)
		? []
		: resultVerdictsOf(experiment, version);

/** What a version changed, and what became of it; the original, what it is. */
function WhatChanged({
	version,
	isAgainstSaid,
}: {
	version: OverviewVersion;
	/** Its result says against which version already. */
	isAgainstSaid?: boolean;
}) {
	if (version.original)
		return <span className="xp-faint">{originalWordsOf(version)}</span>;
	return (
		<span className="xp-what">
			<span className="version-why">{version.why}</span>
			{version.against && !isAgainstSaid && (
				<small>against {version.against}</small>
			)}
			<DecidedTag decided={version.decided} />
		</span>
	);
}

interface Word {
	words: string;
	tone: ResultTone;
	title?: string;
	/** Up to the version it is against: `better than`. */
	against?: string;
}

/** Its result in one word over every criterion, from its first case judged on, however few (runs-cases-waves#D43). It stays
 * while more of its cases run. */
function wordOf(shown: Shown): Word | undefined {
	const { experiment, version } = shown;
	if (version.original) return undefined;
	const plain = (words: string): Word => ({ words, tone: "plain" });
	if (version.isStoppedEarly)
		return {
			...plain("stopped"),
			title: "Stopped before it had a result: it counts in nothing",
		};
	const verdicts = toldBy(shown);
	const overall = overallOf(verdicts);
	if (!overall) {
		if (isJudging(version)) return plain("· judging");
		return !version.progress &&
			(version.unjudged || resultVerdictsOf(experiment, version).length)
			? plain("· not judged")
			: undefined;
	}
	const { mark, word, tone, against } = overall;
	return {
		words: `${mark} ${word}`,
		against: `${mark} ${against}`,
		tone,
		title: [
			...verdicts.map(toldOf),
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
function VersionSays(shown: Shown) {
	const { experiment, version } = shown;
	const word = wordOf(shown);
	const isStopped = isHalted(version) && !version.isStoppedEarly;
	const said =
		word?.against && `${word.against} ${version.against ?? "original"}`;
	return (
		<span
			className={`version-says${version.earlierQuestions ? " earlier" : ""}${version.isStoppedEarly ? " stopped-early" : ""}`}
		>
			<span className="version-line">
				<code title={`Commit ${version.commit.slice(0, 7)}`}>
					{version.name}
				</code>
				{isStopped ? (
					atWork(version)
				) : (
					<>
						{word && (
							<span
								className={`version-word ${word.tone}`}
								title={[said, word.title].filter(Boolean).join("\n")}
							>
								{said ?? word.words}
							</span>
						)}
						<CasesTold version={version} everyCase={experiment.everyCase} />
					</>
				)}
			</span>
			<WhatChanged
				version={version}
				isAgainstSaid={!isStopped && said !== undefined}
			/>
		</span>
	);
}

/** The original before a first version, under its name: its cases, and what the head's line says goes on, in short. */
function OriginalSays({ experiment, version }: Shown) {
	const { everyCase } = experiment;
	const goingOn = goingOnIn(experiment);
	const stands = version.stands ?? everyCase.map(() => "not tried" as const);
	const isRehearsing = isRehearsal(experiment);
	return (
		<span
			className="original-says"
			data-component="OriginalSays"
			title={isRehearsing ? REHEARSAL : undefined}
		>
			{stands.length > 0 && (
				<CaseCover version="original" stands={stands} cases={everyCase} />
			)}
			{(goingOn.since || isRehearsing) && (
				<Pulse live={!!goingOn.since} amber={isRehearsing} beat={0} />
			)}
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

/** The words have the most room, the chart what its squares take; in a narrow list they give way together. */
const SAYS = { fills: true, width: 330, least: 160, givesWay: 1 };
const CHART = { fills: true, width: 132, least: 88, most: 180, givesWay: 1 };

export const versionColumnsOf = (
	experiment: OverviewExperiment,
): GridColumn<OverviewVersion>[] => {
	const saysOf = (version: OverviewVersion) => (
		<VersionSays experiment={experiment} version={version} />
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
			head: <ChartHead />,
			...CHART,
			cell: (version) => <OnChart verdicts={toldBy({ experiment, version })} />,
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

/** A row with no version yet, or none of its own: the one the next version will take, until it joins. */
const rowNamed = (name: string): OverviewVersion => ({
	name,
	original: false,
	commit: "",
});

/** What the row of those stopped goes by: no version's name. */
const STOPPED = "stopped";

/** Newest first, those judged on the rubric as it was apart, said once over them; those stopped, judged on none, after the
 * others; what all are compared with last. */
function groupedOf(
	versions: readonly OverviewVersion[],
	stopped: readonly OverviewVersion[],
): GridGroup<OverviewVersion>[] {
	const original = versions.filter((each) => each.original);
	const tried = versions.filter((each) => !each.original);
	const earlier = tried.filter((each) => each.earlierQuestions);
	const now = tried.filter((each) => !each.earlierQuestions);
	return earlier.length
		? [
				{ rows: [...now, ...stopped] },
				{ name: "On an earlier rubric", rows: earlier },
				{ name: "Compared with", rows: original },
			]
		: [{ rows: [...now, ...stopped, ...original] }];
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
	// what a version is measured by is there first
	const nextToCome = experiment.questions.length
		? experiment.nextToCome
		: undefined;
	const every = experiment.versions.map(asWorkedOn);
	const stopped = everyVersionOf(experiment)
		.filter((each) => each.isStoppedEarly)
		.reverse();
	const isShownStopped = stopped.some(({ name }) => name === props.shown);
	const [isUnfolded, setUnfolded] = useState(isShownStopped);
	// one opened from elsewhere, the menu beside a case, is seen in the list
	useEffect(() => {
		if (isShownStopped) setUnfolded(true);
	}, [isShownStopped]);
	const { listed, earlier } = versionsListed(every, props.shown);
	const rows = isAll ? [...every].reverse() : listed;
	const columns = versionColumnsOf(experiment);
	return (
		<div className="version-list">
			<DataGrid
				component="VersionList"
				label="versions"
				columns={columns}
				groups={groupedOf(
					nextToCome ? [rowNamed(nextToCome), ...rows] : rows,
					stopped.length
						? [rowNamed(STOPPED), ...(isUnfolded ? stopped : [])]
						: [],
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
					if (version.name === STOPPED)
						return {
							testId: "versions-stopped",
							// folded over the one that is open, it stands for it
							isShown: isShownStopped && !isUnfolded,
							isUnfolded,
							onOpen: () => setUnfolded(!isUnfolded),
							across: {
								from: columns[0]?.key ?? "",
								to: columns.at(-1)?.key ?? "",
								says: (
									<span
										className="version-line"
										title="Stopped before they had a result: they count in nothing"
									>
										{stopped.length} stopped
										<span className="xp-faint">
											{stopped.map(({ name }) => name).join(", ")}
										</span>
									</span>
								),
							},
						};
					const place = placeOf(experiment, version);
					return {
						testId: `version-${version.name}`,
						isShown: version.name === props.shown,
						...(isBeforeFirstVersion(experiment) && !version.isStoppedEarly
							? {
									over: <VersionName version={version} />,
								}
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
export const casesWordsOf = (
	experiment: Pick<
		OverviewExperiment,
		"recorded" | "everyCase" | "unnamed" | "phase"
	>,
): string =>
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
