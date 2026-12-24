// An experiment's versions, the left panel: what each changed, the question it is told by with its interval and its word,
// what became of it. The one shown stands beside it; one being replayed says how far it is. Before any version there is no
// grid, the conversations as they come in (runs-cases-waves#D1).
import type {
	ConversationThere,
	OverviewExperiment,
	OverviewVerdict,
	OverviewVersion,
} from "@graph-bench/contracts";
import { useLayoutEffect, useRef, useState } from "react";
import { countOf, dollarsOf } from "../lib/amount-words";
import { DataGrid, type GridColumn, type GridRow } from "../lib/data-grid";
import { ComingCases } from "./coming-cases";
import { type ExperimentPlace, setupAddressOf } from "./experiment-places";
import { IntervalPlot } from "./interval-graph";
import { QuestionGrid } from "./question-grid";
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

/** The comparisons a version is part of. */
export const comparisonsWith = (
	{ comparisons }: OverviewExperiment,
	version: string,
) => comparisons.filter(({ a, b }) => a === version || b === version);

/** D4-5: its replays still coming in (stage 1 or 2, not all in): what it holds now is those, not an earlier comparison's. */
const isReplaying = ({ stage }: OverviewVersion) =>
	stage !== undefined &&
	stage.at <= 2 &&
	(stage.of ?? 0) > 0 &&
	(stage.done ?? 0) < (stage.of ?? 0);

/** D4-5: nothing of it judged and no judge at work on it: a comparison drawn before its last replays holds fewer than it has. */
const isUnjudgedAtRest = ({ unjudged, progress }: OverviewVersion) =>
	unjudged === true && progress === undefined;

/** Where a version opens: its replays while they still come in, or while nothing of it is judged and no judge is at work
 * on it (D4-5), else at its result, else its newest comparison, else its replays; nowhere with none of them. */
export function placeOf(
	{ n: experiment, comparisons }: OverviewExperiment,
	version: OverviewVersion,
): ExperimentPlace | undefined {
	const { name, original, result, unjudged } = version;
	// the original is read by itself, on its own replays (runs-cases-waves#D8)
	if (original) return { experiment, version: name };
	const comparison = result ?? comparisons.find(({ b }) => b === name)?.n;
	if (comparison !== undefined)
		return isReplaying(version) || isUnjudgedAtRest(version)
			? { experiment, version: name }
			: { experiment, comparison };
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

/** The question a version is told by, the first to improve. */
const decidingOf = (
	verdicts: readonly OverviewVerdict[],
): OverviewVerdict | undefined => verdicts.find((each) => !each.guardrail);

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

/** What a version changed, against which when not the original, and what became of it. */
function WhatChanged(props: {
	experiment: OverviewExperiment;
	version: OverviewVersion;
}) {
	const { version } = props;
	if (version.original)
		return <span className="xp-faint">the code as it was</span>;
	return (
		<span className="xp-what">
			<span>
				{version.why}
				{version.against && ` · against ${version.against}`}
			</span>
			<DecidedTag decided={version.decided} />
			{version.earlierQuestions && <Tag>earlier questions</Tag>}
			{!version.progress && (
				<GuardsWorse verdicts={resultVerdictsOf(props.experiment, version)} />
			)}
		</span>
	);
}

/** Its result in one word, or how its replays went while too few conversations are counted (runs-cases-waves#D5). */
function ResultWord(props: {
	experiment: OverviewExperiment;
	version: OverviewVersion;
}) {
	const { version } = props;
	if (version.original) return null;
	if (isJudging(version)) return <Tag>· judging</Tag>;
	const verdict = decidingOf(resultVerdictsOf(props.experiment, version));
	if (!verdict) return version.unjudged ? <Tag>· not judged</Tag> : null;
	const { word, mark, tone } = resultOf(verdict);
	return (
		<Tag tone={tone} title={toldOf(verdict)}>
			{[mark, word].filter(Boolean).join(" ")}
		</Tag>
	);
}

/** The interval's column and the result's, as wide before a result as with the widest: nothing moves as they come in, and
 * how far a version is stands across the two on one line. */
const INTERVAL = { least: 90, width: 168 };
const INTERVAL_NARROW = 84;
const RESULT = { width: 150 };
const RESULT_NARROW = { width: 136 };
const WHAT_LEAST = 140;
/** Under this width what a version changed is read on a line of its own (D1-8). */
const NARROW = 520;

/** The versions' columns; narrow, what each changed goes under its row at the list's whole width. */
export function versionColumnsOf(
	experiment: OverviewExperiment,
	isNarrow: boolean,
): GridColumn<OverviewVersion>[] {
	return [
		{
			key: "version",
			head: "Version",
			isKey: true,
			stays: true,
			cell: ({ name, commit }) => (
				<code title={`Commit ${commit.slice(0, 7)}`}>{name}</code>
			),
		},
		...(isNarrow
			? []
			: [
					{
						key: "what",
						head: "What changed",
						fills: true,
						least: WHAT_LEAST,
						isRead: true,
						cell: (version: OverviewVersion) => (
							<WhatChanged experiment={experiment} version={version} />
						),
					},
				]),
		{
			key: "interval",
			head: "Confidence interval",
			...(isNarrow
				? { fills: true, least: INTERVAL_NARROW }
				: { givesWay: 1, ...INTERVAL }),
			cell: (version) => {
				const { original, itself = [] } = version;
				const verdict = decidingOf(
					original ? itself : resultVerdictsOf(experiment, version),
				);
				// before it was read against itself, the original has nothing to draw
				if (original && !verdict?.spread) return null;
				return <IntervalPlot verdict={verdict} isBandAlone={original} />;
			},
		},
		{
			key: "result",
			head: "Result",
			...(isNarrow ? RESULT_NARROW : RESULT),
			cell: (version) => (
				<ResultWord experiment={experiment} version={version} />
			),
		},
	];
}

/** A version's state in tags, beside its name: what became of it, how far it is, that no judge was asked. */
export const VersionTags = ({ version }: { version: OverviewVersion }) => (
	<>
		<DecidedTag decided={version.decided} />
		{atWork(version) ??
			(version.unjudged && <span className="xp-faint">not judged</span>)}
	</>
);

/** What stands where a version's result would while its replays come in, or once its line stopped; its own panel says the
 * time left. */
const atWork = (version: OverviewVersion) => {
	const { progress, stage } = version;
	return stage && (stage.halt || (progress && !isJudging(version))) ? (
		<StageTrack stage={stage} isBrief />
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
	const says = atWork(version);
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
	// the list's own width decides, never the window's
	const [room, setRoom] = useState<number>();
	const place = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const box = place.current;
		if (!box) return;
		const measure = () => setRoom(box.clientWidth);
		measure();
		const watch = new ResizeObserver(measure);
		watch.observe(box);
		return () => watch.disconnect();
	}, []);
	const isNarrow = room !== undefined && room <= NARROW;
	return (
		<div ref={place}>
			<DataGrid
				component="VersionList"
				label="versions"
				columns={versionColumnsOf(experiment, isNarrow)}
				groups={[{ rows: isAll ? [...experiment.versions].reverse() : listed }]}
				keyOf={({ name }) => name}
				rowOf={(version) => {
					const place = placeOf(experiment, version);
					return {
						testId: `version-${version.name}`,
						isShown: version.name === props.shown,
						...acrossResult(version),
						...(isNarrow
							? {
									under: (
										<WhatChanged experiment={experiment} version={version} />
									),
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

/** `9 of 10 cases`: the conversations its versions ran on, of those there are. */
const casesUsedWordsOf = ({ cases, recorded }: OverviewExperiment): string =>
	`${cases} of ${countOf(recorded, "case")}`;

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
	/** With no version there is no stage to tell but the original's replays. */
	const isUnderWay =
		tried > 0 || !!experiment.doing || !!experiment.stage?.halt;
	return (
		<>
			<header className="xp-top" data-component="ExperimentHead" tabIndex={-1}>
				<h1>{experiment.question}</h1>
			</header>
			<div className="xp-sub">
				{experiment.ended && (
					<span className="xp-faint">{experiment.ended}</span>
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
						{casesUsedWordsOf(experiment)}
					</button>
				) : (
					<span>no case yet</span>
				)}
				<span title="Cost of the replays">{dollarsOf(experiment.spent)}</span>
				{experiment.questions.length > 0 ? (
					<button
						type="button"
						className="xp-link"
						aria-expanded={isAsking}
						onClick={() => setAsking(!isAsking)}
					>
						Questions
					</button>
				) : (
					<span>no question yet</span>
				)}
			</div>
			{experiment.phase === "running" && experiment.stage && isUnderWay && (
				<div className="xp-stage-line">
					<StageTrack stage={experiment.stage} isBrief />
				</div>
			)}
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
