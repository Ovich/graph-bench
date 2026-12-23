// An experiment's versions, the left panel: what each changed, a mark a question against the original, what became of it.
// The one shown stands beside it; one being replayed or judged says how far it is.
import type {
	OverviewExperiment,
	OverviewVersion,
} from "@graph-bench/contracts";
import { useLayoutEffect, useRef, useState } from "react";
import { countOf, dollarsOf } from "../lib/amount-words";
import { DataGrid, type GridColumn, type GridRow } from "../lib/data-grid";
import {
	type CriterionHeads,
	criterionColumnsOf,
	namesLeastOf,
	numbersLeastOf,
} from "./criterion-column";
import { type ExperimentPlace, setupAddressOf } from "./experiment-places";
import { QuestionGrid } from "./question-grid";
import { StageTrack } from "./stage";
import { stepOf } from "./steps";
import { VerdictLine } from "./verdict-line";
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

/** A version set aside: judged no more, its results from the questions it was last judged on. */
export const SetAsideTag = ({ rubric }: { rubric?: number }) => (
	<Tag
		title={`Set aside: not judged again.${rubric ? ` Its results are from questions ${rubric}.` : ""}`}
	>
		set aside
	</Tag>
);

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
	const { name, result, unjudged } = version;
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
	result: OverviewVersion["result"],
) => comparisons.find(({ n }) => n === result)?.verdicts ?? [];

/** The least the columns beside the criteria take: the version's name, what it changed, how many comparisons. */
const VERSION_LEAST = 80;
const WHAT_LEAST = 140;
const WHAT_NUMBERED = 100;
const COMPARISONS = 100;

/** How the criteria's heads stand in the list's own width, never the window's; as named before it is measured. */
export function criterionHeadsOf(
	room: number | undefined,
	isAlone: boolean,
	questions: OverviewExperiment["questions"],
): CriterionHeads {
	if (room === undefined) return "named";
	const beside = VERSION_LEAST + WHAT_LEAST + (isAlone ? COMPARISONS : 0);
	if (room >= beside + namesLeastOf(questions)) return "named";
	return room >= beside + numbersLeastOf(questions) ? "numbered" : "narrow";
}

/** What a version changed, how its result reads and what became of it. */
function WhatChanged(props: {
	experiment: OverviewExperiment;
	version: OverviewVersion;
}) {
	const { why, decided, setAside, result, original } = props.version;
	return (
		<span className="xp-what">
			<span className="xp-what-lines">
				<span className="dg-words">{why}</span>
				{!original && (
					<VerdictLine
						isBrief
						verdicts={resultVerdictsOf(props.experiment, result)}
					/>
				)}
			</span>
			<DecidedTag decided={decided} />
			{setAside && <SetAsideTag {...setAside} />}
		</span>
	);
}

export function versionColumnsOf(
	experiment: OverviewExperiment,
	isAlone: boolean,
	heads: CriterionHeads,
): GridColumn<OverviewVersion>[] {
	return [
		{
			key: "version",
			head: "Version",
			isKey: true,
			stays: true,
			...(heads === "narrow" ? { fills: true } : {}),
			cell: ({ name, commit }) => (
				<code title={`Commit ${commit.slice(0, 7)}`}>{name}</code>
			),
		},
		// narrow, what it changed is read under the row at the list's whole width, never a word or two a line (D1-8)
		...(heads === "narrow"
			? []
			: [
					{
						key: "what",
						head: "What changed",
						stays: true,
						fills: true,
						// beside numbers, what it changed gives way further
						least: heads === "numbered" ? WHAT_NUMBERED : WHAT_LEAST,
						most: 560,
						isTwoLines: true,
						cell: (version: OverviewVersion) => (
							<WhatChanged experiment={experiment} version={version} />
						),
					},
				]),
		...criterionColumnsOf<OverviewVersion>(
			experiment.questions,
			({ result }) => resultVerdictsOf(experiment, result),
			({ name, original }) => {
				if (original) return undefined;
				const first = experiment.versions.find((each) => each.original)?.name;
				const beside = experiment.comparisons.find(
					({ a, b, set }) => b === name && a !== first && !set,
				);
				return beside && { version: beside.a, verdicts: beside.verdicts };
			},
			heads,
		),
		// the panel beside the list says it of the one open; narrow, it gives way so what stays fits a phone's width (D1-8)
		...(isAlone && heads !== "narrow"
			? [
					{
						key: "comparisons",
						head: "Comparisons",
						holds: "num" as const,
						cell: ({ name, original }: OverviewVersion) =>
							!original && (comparisonsWith(experiment, name).length || ""),
					},
				]
			: []),
	];
}

/** A version's state in tags, beside its name: what became of it, how far it is, that no judge was asked. */
export const VersionTags = ({ version }: { version: OverviewVersion }) => (
	<>
		<DecidedTag decided={version.decided} />
		{beforeMarks(version)}
	</>
);

/** What stands where a version's marks would, until its judges have said something. */
const beforeMarks = ({ progress, stage, unjudged }: OverviewVersion) =>
	stage && (progress || stage.halt) ? (
		<StageTrack stage={stage} />
	) : unjudged ? (
		<span className="xp-faint">not judged</span>
	) : undefined;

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

function acrossMarks(
	{ questions }: OverviewExperiment,
	version: OverviewVersion,
): Pick<GridRow, "across"> {
	const says = beforeMarks(version);
	const [from, to] = [questions[0], questions.at(-1)];
	return says && from && to
		? { across: { from: `on ${from.name}`, to: `on ${to.name}`, says } }
		: {};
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
	const isAlone = props.shown === undefined;
	// the list's own width decides, never the window's: under what the names need, their numbers stand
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
	const heads = criterionHeadsOf(room, isAlone, experiment.questions);
	return (
		<div ref={place}>
			<DataGrid
				component="VersionList"
				label="versions"
				columns={versionColumnsOf(experiment, isAlone, heads)}
				groups={[{ rows: isAll ? [...experiment.versions].reverse() : listed }]}
				keyOf={({ name }) => name}
				rowOf={(version) => {
					const place = version.original
						? undefined
						: placeOf(experiment, version);
					return {
						testId: `version-${version.name}`,
						isShown: version.name === props.shown,
						...(version.setAside ? { isQuiet: true } : {}),
						...acrossMarks(experiment, version),
						...(heads === "narrow"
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

/** `8 of 30 cases`: those its versions ran on, of those recorded; one that held some back from its start, `7 conversations
 * (+6 held back)`, one unit, as every verb counts them (T123). */
export const heldBackWordsOf = ({
	cases,
	workedOn,
	heldBack,
	recorded,
}: OverviewExperiment): string =>
	heldBack
		? `${countOf(workedOn, "conversation")} (+${heldBack} held back)`
		: recorded === undefined
			? countOf(cases, "case")
			: `${cases} of ${countOf(recorded, "case")}`;

/** The panel: what the experiment asks, its key figures, its versions. */
export function VersionsPanel(props: {
	experiment: OverviewExperiment;
	shown?: string;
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
				<button
					type="button"
					className="xp-link"
					title={
						experiment.heldBack
							? `${countOf(experiment.workedOn, "conversation")} to work on, ${experiment.heldBack} held back for the finish`
							: experiment.recorded === undefined
								? undefined
								: "The recorded cases its versions ran on"
					}
					onClick={() => onAddress(setupAddressOf(experiment.n))}
				>
					{heldBackWordsOf(experiment)}
				</button>
				<span title="Cost of the replays">{dollarsOf(experiment.spent)}</span>
				{experiment.questions.length > 0 && (
					<button
						type="button"
						className="xp-link"
						aria-expanded={isAsking}
						onClick={() => setAsking(!isAsking)}
					>
						Questions
					</button>
				)}
			</div>
			{experiment.phase === "running" && experiment.stage && (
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
			<VersionList
				experiment={experiment}
				shown={props.shown}
				onPlace={props.onPlace}
				onShown={props.onShown}
			/>
		</>
	);
}
