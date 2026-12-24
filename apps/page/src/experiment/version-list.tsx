// An experiment's versions, the left panel: what each changed, the question it is told by with its interval and its word,
// what became of it. The one shown stands beside it; one being replayed says how far it is. Before any version the original
// stands there alone, what comes next over it once it is known (runs-cases-waves#D18).
import {
	type ExperimentStage,
	noneWordsOf,
	type OverviewExperiment,
	type OverviewVerdict,
	type OverviewVersion,
} from "@graph-bench/contracts";
import { useLayoutEffect, useRef, useState } from "react";
import { countOf, dollarsOf } from "../lib/amount-words";
import { DataGrid, type GridColumn, type GridRow } from "../lib/data-grid";
import { Live } from "../lib/pulse";
import {
	isBeforeFirstVersion,
	NO_EXPERIMENT,
	originalWordsOf,
} from "./before-first-version";
import type { ExperimentPlace } from "./experiment-places";
import { ListedInterval } from "./interval-graph";
import { IntervalHead } from "./interval-tips";
import { Rubric } from "./question-grid";
import { decidingOf } from "./questions";
import { Shadow } from "./shadow";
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
		return (
			<span className="xp-faint">{originalWordsOf(props.experiment)}</span>
		);
	return (
		<span className="xp-what">
			<span>
				{version.why}
				{version.against && (
					<span className="xp-whole"> · against {version.against}</span>
				)}
			</span>
			<DecidedTag decided={version.decided} />
			{version.earlierQuestions && <Tag>earlier rubric</Tag>}
			{!version.progress && (
				<GuardsWorse verdicts={resultVerdictsOf(props.experiment, version)} />
			)}
		</span>
	);
}

/** Its result in one word, or, while too few cases are counted, how its replays went and on how many (runs-cases-waves#D5). */
export function ResultWord(props: {
	experiment: OverviewExperiment;
	version: OverviewVersion;
}) {
	const { version } = props;
	if (isJudging(version)) return <Tag>· judging</Tag>;
	if (version.original) return null;
	const verdict = decidingOf(resultVerdictsOf(props.experiment, version));
	if (!verdict) return version.unjudged ? <Tag>· not judged</Tag> : null;
	const { word, mark, tone } = resultOf(verdict);
	return (
		<Tag tone={tone} title={toldOf(verdict)}>
			{[mark, word].filter(Boolean).join(" ")}
			{verdict.replays && verdict.cases
				? ` · ${countOf(verdict.cases, "case")}`
				: ""}
		</Tag>
	);
}

/** `2 in this round`, while a line is at work on it; else `partial · 1 of 12 cases`: judged on some of the experiment's cases alone; its tip, what is missing. */
export function PartlyWords({
	version,
	isShort,
}: {
	version: OverviewVersion;
	/** In the list, beside its word on one line: the row stays as high (its tip has the rest). */
	isShort?: boolean;
}) {
	const { partly, progress, inRound } = version;
	if (progress && inRound)
		return (
			<span className="xp-partly round" data-component="InRound">
				{inRound.length} {isShort ? "running" : "in this round"}
			</span>
		);
	if (!partly || progress) return null;
	const { judged, of, untried, unjudged } = partly;
	return (
		<span
			className="xp-partly"
			data-component="PartlyJudged"
			title={[
				`${judged} of ${countOf(of, "case")} judged`,
				untried && `${untried} not tried`,
				unjudged && `${unjudged} replayed, not judged`,
			]
				.filter(Boolean)
				.join("\n")}
		>
			{isShort
				? `${judged} of ${of}`
				: `partial · ${judged} of ${countOf(of, "case")}`}
		</span>
	);
}

/** The interval's column and the result's, as wide before a result as with the widest: nothing moves as they come in, and
 * how far a version is stands across the two. */
const INTERVAL = { width: 133 };
const NARROW_INTERVAL = { fills: true, least: 90 };
/** Across the two, `replaying v4 · 12 of 27 replays` in one line; what stopped a version over two, as high as a row (F9). In
 * a narrow list as wide as what it says itself. */
const RESULT = { width: 172 };
/** Always as wide whatever it holds: 150, or, where the list has less, what a word takes, a longer one over two lines. */
const NARROW_RESULT = {
	room: 150,
	most: 150,
	least: 90,
	givesWay: 1,
	isTwoLines: true,
};
const WHAT_LEAST = 155;
/** With no more room than this beside its result, what a version changed is read on a line of its own (D1-8). */
const NARROW_BESIDE_RESULT = 366;

/** The versions' columns; narrow, what each changed goes under its row at the list's whole width. */
export function versionColumnsOf(
	experiment: OverviewExperiment,
	isNarrow: boolean,
): GridColumn<OverviewVersion>[] {
	const what: GridColumn<OverviewVersion> = {
		key: "what",
		head: "What changed",
		fills: true,
		least: WHAT_LEAST,
		isRead: true,
		cell: (version) => (
			<WhatChanged experiment={experiment} version={version} />
		),
	};
	const version: GridColumn<OverviewVersion> = {
		key: "version",
		head: "Version",
		isKey: true,
		stays: true,
		cell: ({ name, commit }) => (
			<code title={commit && `Commit ${commit.slice(0, 7)}`}>{name}</code>
		),
	};
	// with nothing to compare, no result is waited for
	if (isBeforeFirstVersion(experiment)) return [version, what];
	return [
		version,
		...(isNarrow ? [] : [what]),
		{
			key: "interval",
			head: <IntervalHead />,
			...(isNarrow ? NARROW_INTERVAL : INTERVAL),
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
			...(isNarrow ? NARROW_RESULT : RESULT),
			cell: (version) => (
				<span className="xp-result">
					<ResultWord experiment={experiment} version={version} />
					<PartlyWords version={version} isShort />
				</span>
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

/** Where a version stands: stopped there, also while another one's line is at work. */
export const stageOf = ({
	stage,
	stopped,
}: OverviewVersion): ExperimentStage | undefined =>
	stage && stopped && !stage.halt
		? { ...stage, halt: { cause: stopped.words, who: "agent", at: stopped.at } }
		: stage;

/** Its replays come in, or its line stopped: how far it is stands where its result would. */
export const isBeforeResult = (version: OverviewVersion) =>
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
	// what a version is measured by is there first
	const nextToCome = experiment.questions.length
		? experiment.nextToCome
		: undefined;
	const { listed, earlier } = versionsListed(experiment.versions, props.shown);
	const rows = isAll ? [...experiment.versions].reverse() : listed;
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
	const isFirst = isBeforeFirstVersion(experiment);
	const isNarrow =
		!isFirst &&
		room !== undefined &&
		room <= NARROW_BESIDE_RESULT + RESULT.width;
	return (
		<div ref={place}>
			<DataGrid
				component="VersionList"
				label="versions"
				columns={versionColumnsOf(experiment, isNarrow)}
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
							across: {
								from: "what",
								to: "what",
								says: (
									<span className="xp-faint">
										comes next: one change, on the same cases
									</span>
								),
							},
						};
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
				{experiment.doing && !isFirst ? (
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
						<span>{countOf(experiment.recorded, "case")}</span>
					)
				) : (
					<>
						<span>{countOf(tried, "version")}</span>
						<span>{casesWordsOf(experiment)}</span>
						<span title="Cost of the replays">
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
