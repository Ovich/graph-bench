// An experiment's versions, the left panel: what each changed, the question it is told by with its interval and its word,
// what became of it. The one shown stands beside it; one being replayed says how far it is. Before any version the original
// stands there alone, what comes next over it once it is known (runs-cases-waves#D18).
import {
	decisionWords,
	type ExperimentStage,
	judgedTakenOutWords,
	noneWordsOf,
	type OverviewExperiment,
	type OverviewVerdict,
	type OverviewVersion,
} from "@graph-bench/contracts";
import { useState } from "react";
import { countOf, dollarsOf } from "../lib/amount-words";
import { DataGrid, type GridColumn, type GridRow } from "../lib/data-grid";
import { Live } from "../lib/pulse";
import {
	budgetAwaited,
	isBeforeFirstVersion,
	NO_EXPERIMENT,
	originalWordsOf,
} from "./before-first-version";
import { CaseCover, casesIn, standWords } from "./case-cover";
import type { ExperimentPlace } from "./experiment-places";
import { ListedInterval } from "./interval-graph";
import { IntervalHead } from "./interval-tips";
import { listedWordsOf, standsOnRuns } from "./listed-cases";
import { workIn } from "./now-doing";
import { goingOnIn, YourTurn } from "./now-line";
import { Rubric } from "./question-grid";
import { decidingOf } from "./questions";
import { Shadow } from "./shadow";
import { StageTrack } from "./stage";
import { stepOf } from "./steps";
import { resultOf, toldOf } from "./verdict-figures";
import { EarlierRubricTag, Tag } from "./verdict-parts";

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

/** Where a version opens: on what confirmed it, else on its result, which stays while a new wave is at work; on its replays
 * while nothing of it is judged and no judge is at work on it (D4-5); nowhere with none of them. */
export function placeOf(
	{ n: experiment, comparisons }: OverviewExperiment,
	{ name, original, confirmation, result, unjudged, progress }: OverviewVersion,
): ExperimentPlace | undefined {
	// the original is read by itself, on its own replays (runs-cases-waves#D8)
	if (original || (unjudged && progress?.doing !== "judging"))
		return { experiment, version: name };
	const comparison =
		confirmation ?? result ?? comparisons.find(({ b }) => b === name)?.n;
	if (comparison !== undefined) return { experiment, comparison };
	return unjudged ? { experiment, version: name } : undefined;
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

/** Its questions that must not get worse, how many did; read once no judge is at work on it. */
function GuardsWorse({ verdicts }: { verdicts: readonly OverviewVerdict[] }) {
	const worse = verdicts.filter(
		(each) => each.guardrail && resultOf(each).tone === "err",
	).length;
	return worse ? (
		<span className="xp-got-worse">must not get worse: {worse} got worse</span>
	) : null;
}

/** What a version changed, and what became of it. */
function WhatChanged(props: {
	experiment: OverviewExperiment;
	version: OverviewVersion;
}) {
	const { version } = props;
	if (version.original)
		return <span className="xp-faint">{originalWordsOf(version)}</span>;
	return (
		<span className="xp-what">
			<span>{version.why}</span>
			{version.against && <small>against {version.against}</small>}
			<DecidedTag decided={version.decided} />
			{version.earlierQuestions && <EarlierRubricTag />}
			{!version.progress && (
				<GuardsWorse verdicts={resultVerdictsOf(props.experiment, version)} />
			)}
		</span>
	);
}

/** Its result in one word, from its first case judged on, however few (runs-cases-waves#D43). It stays while more of its cases
 * run. */
export function ResultWord({ experiment, version }: Shown) {
	if (version.original) return null;
	const verdict = decidingOf(resultVerdictsOf(experiment, version));
	if (
		!verdict ||
		verdict.standing === "not judged yet" ||
		isNoReplayJudged(version)
	) {
		if (isJudging(version)) return <Tag>· judging</Tag>;
		return !version.progress && (version.unjudged || verdict) ? (
			<Tag>· not judged</Tag>
		) : null;
	}
	const { word, mark, tone } = resultOf(verdict);
	return (
		<Tag
			tone={tone}
			title={[
				toldOf(verdict),
				...(version.judgedTakenOut?.length
					? [judgedTakenOutWords(version.judgedTakenOut)]
					: []),
			].join("\n")}
		>
			{[mark, word].filter(Boolean).join(" ")}
		</Tag>
	);
}

/** `2 running`, `2 replayed` while they wait for their judge, `8 judging` again on a changed rubric, `8 of 12`: how many of the
 * cases it is judged on. */
function CasesTried({ experiment, version }: Shown) {
	const { name } = version;
	const { everyCase } = experiment;
	// its row is as high before any stand is known
	if (!version.stands) return <span className="cases-tried" />;
	const stands = standsOnRuns(version.stands, everyCase);
	const running = casesIn(stands, "in this wave");
	// in short, its row as high: the squares and the head of its cases say "not judged" beside it
	const waiting = version.progress ? casesIn(stands, "replayed") : 0;
	const isAnew = version.earlierQuestions && isJudging(version);
	return (
		<span className="cases-tried">
			<CaseCover version={name} stands={version.stands} cases={everyCase} />
			<small
				title={
					waiting && !running
						? `${waiting} ${standWords("replayed", name)}`
						: undefined
				}
			>
				{running
					? `${running} running`
					: waiting
						? `${waiting} ${isAnew ? "judging" : "replayed"}`
						: `${casesIn(stands, "judged")} of ${stands.length}`}
			</small>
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

/** Which version, and what it changed, over its figures: however wide the list. */
const VersionName = ({ experiment, version }: Shown) => (
	<span className="version-name">
		<code title={`Commit ${version.commit.slice(0, 7)}`}>{version.name}</code>
		<WhatChanged experiment={experiment} version={version} />
	</span>
);

/** The interval's head on one line, but where the list is too narrow for it. */
const INTERVAL = { fills: true, width: 133, least: 87, givesWay: 4 };
const RESULT = { width: 118, least: 92, givesWay: 1 };
/** The squares go over more lines before they take the interval's room. */
const CASES = { least: 76, most: 320, givesWay: 2 };

export const versionColumnsOf = (
	experiment: OverviewExperiment,
): GridColumn<OverviewVersion>[] => {
	const cases: GridColumn<OverviewVersion> = {
		key: "cases",
		head: "Cases tried",
		...CASES,
		cell: (version) => <CasesTried experiment={experiment} version={version} />,
	};
	// with nothing to compare, no result is waited for
	if (isBeforeFirstVersion(experiment))
		return [
			{
				key: "says",
				fills: true,
				cell: (version) => (
					<OriginalSays experiment={experiment} version={version} />
				),
			},
		];
	const itself =
		experiment.versions.find(({ original }) => original)?.itself ?? [];
	return [
		cases,
		{
			key: "interval",
			head: <IntervalHead />,
			...INTERVAL,
			cell: (version) => {
				const verdict = version.original
					? undefined
					: decidingOf(resultVerdictsOf(experiment, version));
				// before a result, how far the original moves against itself
				return (
					<ListedInterval
						verdict={verdict ?? decidingOf(itself)}
						isBandAlone={!verdict}
					/>
				);
			},
		},
		{
			key: "result",
			head: "Result",
			...RESULT,
			cell: (version) => (
				<ResultWord experiment={experiment} version={version} />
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

function acrossResult(version: OverviewVersion): Pick<GridRow, "across"> {
	// while its replays come in, its cases say how many run
	const says = stageOf(version)?.halt && atWork(version);
	return says ? { across: { from: "interval", to: "result", says } } : {};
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
	const { listed, earlier } = versionsListed(experiment.versions, props.shown);
	const rows = isAll ? [...experiment.versions].reverse() : listed;
	return (
		<div>
			<DataGrid
				component="VersionList"
				label="versions"
				columns={versionColumnsOf(experiment)}
				groups={[
					{
						rows: nextToCome ? [versionToCome(nextToCome), ...rows] : rows,
					},
				]}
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
						...acrossResult(version),
						over: <VersionName experiment={experiment} version={version} />,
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
						<span>{countOf(tried, "version")}</span>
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
