// An experiment's versions, the left panel: what each changed, the question it is told by with its interval and its word,
// what became of it. The one shown stands beside it; one being replayed says how far it is. Before any version there is no
// grid, the conversations as they come in (runs-cases-waves#D1).
import {
	type ConversationThere,
	type ExperimentStage,
	noneWordsOf,
	type OverviewExperiment,
	type OverviewVerdict,
	type OverviewVersion,
} from "@graph-bench/contracts";
import { useState } from "react";
import { countOf, dollarsOf } from "../lib/amount-words";
import { DataGrid, type GridColumn, type GridRow } from "../lib/data-grid";
import { Live } from "../lib/pulse";
import { CaseCover, casesIn } from "./case-cover";
import { ComingCases } from "./coming-cases";
import { type ExperimentPlace, setupAddressOf } from "./experiment-places";
import { ListedInterval } from "./interval-graph";
import { IntervalHead } from "./interval-tips";
import { QuestionGrid } from "./question-grid";
import { decidingOf } from "./questions";
import { StageTrack } from "./stage";
import { stepOf } from "./steps";
import { resultOf, toldOf } from "./verdict-figures";
import { Tag } from "./verdict-parts";

type Decided = NonNullable<OverviewVersion["decided"]>;

const TONES: Record<Decided["kind"], "ok" | "err"> = {
	confirmed: "ok",
	"not confirmed": "err",
};

/** What became of a version, its reason in the tooltip. */
export function DecidedTag({ decided }: { decided?: Decided }) {
	if (!decided) return null;
	const { kind, reason } = decided;
	return (
		<Tag tone={TONES[kind]} title={reason}>
			{kind}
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

/** Where an experiment opens from the list: at its newest version there is something to read of, else on its versions alone. */
export const openingPlaceOf = (
	experiment: OverviewExperiment,
): ExperimentPlace =>
	experiment.versions
		.filter(({ original }) => !original)
		.map((version) => placeOf(experiment, version))
		.findLast((place) => place !== undefined) ?? { experiment: experiment.n };

/** What a version's result says, question by question; none before it has one. */
const resultVerdictsOf = (
	{ comparisons }: OverviewExperiment,
	{ result }: OverviewVersion,
) => comparisons.find(({ n }) => n === result)?.verdicts ?? [];

const isJudging = ({ progress }: OverviewVersion) =>
	progress?.doing === "judging";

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
		return <span className="xp-faint">the code as it was</span>;
	return (
		<span className="xp-what">
			<span>{version.why}</span>
			<DecidedTag decided={version.decided} />
			{version.earlierQuestions && <Tag>earlier rubric</Tag>}
			{!version.progress && (
				<GuardsWorse verdicts={resultVerdictsOf(props.experiment, version)} />
			)}
		</span>
	);
}

/** Its result in one word, from its first case judged on, however few (runs-cases-waves#D43). It stays while more of its cases
 * run. Read against another version than the original, it says which beside it. */
export function ResultWord({ experiment, version }: Shown) {
	if (version.original) return null;
	const verdict = decidingOf(resultVerdictsOf(experiment, version));
	if (!verdict || verdict.standing === "not judged yet") {
		if (isJudging(version)) return <Tag>· judging</Tag>;
		return version.unjudged && !version.progress ? (
			<Tag>· not judged</Tag>
		) : null;
	}
	const { word, mark, tone } = resultOf(verdict);
	return (
		<span className="result-word">
			<Tag tone={tone} title={toldOf(verdict)}>
				{[mark, word].filter(Boolean).join(" ")}
			</Tag>
			{version.against && <small>against {version.against}</small>}
		</span>
	);
}

/** `2 running`, `8 of 12`: how many of the cases it is judged on. */
function CasesTried({ experiment, version }: Shown) {
	const { stands, name } = version;
	// its row is as high before any stand is known
	if (!stands) return <span className="cases-tried" />;
	const running = casesIn(stands, "in this wave");
	return (
		<span className="cases-tried">
			<CaseCover version={name} stands={stands} cases={experiment.everyCase} />
			<small>
				{running
					? `${running} running`
					: `${casesIn(stands, "judged")} of ${stands.length}`}
			</small>
		</span>
	);
}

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
/** With what it is read against beside it, where one is not against the original; under it in a narrow list. */
const RESULT_AGAINST = { ...RESULT, width: 192, givesWay: 3 };

export const versionColumnsOf = (
	experiment: OverviewExperiment,
): GridColumn<OverviewVersion>[] => [
	{
		key: "cases",
		head: "Cases tried",
		...CASES,
		cell: (version) => <CasesTried experiment={experiment} version={version} />,
	},
	{
		key: "interval",
		head: <IntervalHead />,
		...INTERVAL,
		cell: (version) => {
			const { original, itself = [] } = version;
			const verdict = decidingOf(
				original ? itself : resultVerdictsOf(experiment, version),
			);
			return <ListedInterval verdict={verdict} isBandAlone={original} />;
		},
	},
	{
		key: "result",
		head: "Result",
		...(experiment.versions.some(({ against }) => against)
			? RESULT_AGAINST
			: RESULT),
		cell: (version) => <ResultWord experiment={experiment} version={version} />,
	},
];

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
	const { listed, earlier } = versionsListed(experiment.versions, props.shown);
	return (
		<div>
			<DataGrid
				component="VersionList"
				label="versions"
				columns={versionColumnsOf(experiment)}
				groups={[{ rows: isAll ? [...experiment.versions].reverse() : listed }]}
				keyOf={({ name }) => name}
				rowOf={(version) => {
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

/** `9 of 10 cases`: the conversations its versions ran on, of those there are; those there are once it ended with none run
 * on; `no case yet` before any is recorded. At its head and in the list of experiments. */
export const casesWordsOf = ({
	cases,
	recorded,
	phase,
}: OverviewExperiment): string =>
	recorded
		? `${cases || phase !== "ended" ? `${cases} of ` : ""}${countOf(recorded, "case")}`
		: noneWordsOf("case", phase);

/** The panel: what the experiment asks, its key figures, its versions. */
export function VersionsPanel(props: {
	experiment: OverviewExperiment;
	shown?: string;
	/** Before any version: the conversation whose replays are open. */
	conversation?: string | undefined;
	/** Opens what the original answered in one. */
	onAnswers: (conversation: ConversationThere) => void;
	onPlace: (place: ExperimentPlace) => void;
	onShown: () => void;
	onAddress: (address: string) => void;
}) {
	const { experiment, onAddress } = props;
	const [isAsking, setAsking] = useState(false);
	const { step, final } = experiment;
	const tried = experiment.versions.filter((each) => !each.original).length;
	return (
		<>
			<header className="xp-top" data-component="ExperimentHead" tabIndex={-1}>
				<h1>{experiment.question}</h1>
			</header>
			<div className="xp-sub xp-facts">
				{experiment.doing ? (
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
				<span>{countOf(tried, "version")}</span>
				{experiment.recorded > 0 ? (
					<button
						type="button"
						className="xp-link"
						title="The recorded cases its versions ran on"
						onClick={() => onAddress(setupAddressOf(experiment.n))}
					>
						{casesWordsOf(experiment)}
					</button>
				) : (
					<span>{casesWordsOf(experiment)}</span>
				)}
				<span title="Cost of the replays">{dollarsOf(experiment.spent)}</span>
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
					<span>{noneWordsOf("rubric", experiment.phase)}</span>
				)}
			</div>
			{isAsking && (
				<div className="xp-block">
					<QuestionGrid
						questions={experiment.questions}
						steps={{
							workOn: step,
							...(final ? { final } : {}),
						}}
					/>
				</div>
			)}
			{tried > 0 ? (
				<VersionList
					experiment={experiment}
					shown={props.shown}
					onPlace={props.onPlace}
					onShown={props.onShown}
				/>
			) : (
				<ComingCases
					experiment={experiment}
					shown={props.conversation}
					onAnswers={props.onAnswers}
					onShown={props.onShown}
				/>
			)}
		</>
	);
}
