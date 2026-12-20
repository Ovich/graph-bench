// An experiment's versions, the left panel: what each changed, a mark a question against the original, what became of it.
// The one shown stands beside it; one being replayed or judged says how far it is.
import type {
	OverviewExperiment,
	OverviewVersion,
	VersionProgress,
} from "@graph-bench/contracts";
import { useState } from "react";
import { countOf, dollarsOf } from "../lib/amount-words";
import { DataGrid, type GridColumn, type GridRow } from "../lib/data-grid";
import { type ExperimentPlace, setupAddressOf } from "./experiment-places";
import { QuestionGrid } from "./question-grid";
import { stepOf } from "./steps";
import { LiveDot, ResultMark, Tag } from "./verdict-parts";

type Decided = NonNullable<OverviewVersion["decided"]>;

const DECIDED: Record<
	Exclude<Decided["kind"], "continue">,
	{ word: string; tone: "ok" | "err" | "plain" }
> = {
	keep: { word: "kept", tone: "ok" },
	confirmed: { word: "confirmed", tone: "ok" },
	"not confirmed": { word: "not confirmed", tone: "err" },
	drop: { word: "dropped", tone: "plain" },
};

/** What became of a version, its reason in the tooltip. */
export function DecidedTag({ decided }: { decided?: Decided }) {
	if (!decided || decided.kind === "continue") return null;
	const { word, tone } = DECIDED[decided.kind];
	return (
		<Tag
			tone={tone}
			title={[decided.reason, decided.words && `"${decided.words}"`]
				.filter(Boolean)
				.join("\n")}
		>
			{word}
		</Tag>
	);
}

export const progressWordsOf = ({ doing, done, of }: VersionProgress) =>
	`${doing} ${done} of ${of}`;

/** The comparisons a version is part of. */
export const comparisonsWith = (
	{ comparisons }: OverviewExperiment,
	version: string,
) => comparisons.filter(({ a, b }) => a === version || b === version);

/** Where a version opens: at its result, else its newest comparison, else its replays; nowhere with none of them. */
export function placeOf(
	{ n: experiment, comparisons }: OverviewExperiment,
	{ name, result, unjudged }: OverviewVersion,
): ExperimentPlace | undefined {
	const comparison = result ?? comparisons.find(({ b }) => b === name)?.n;
	if (comparison !== undefined) return { experiment, comparison };
	return unjudged ? { experiment, version: name } : undefined;
}

function columnsOf(
	experiment: OverviewExperiment,
	isAlone: boolean,
): GridColumn<OverviewVersion>[] {
	const resultOn = ({ result }: OverviewVersion, question: string) =>
		experiment.comparisons
			.find(({ n }) => n === result)
			?.verdicts.find(({ criterion }) => criterion === question);
	return [
		{
			key: "version",
			head: "Version",
			isKey: true,
			stays: true,
			cell: ({ name, commit }) => (
				<code title={commit.slice(0, 7)}>{name}</code>
			),
		},
		{
			key: "what",
			head: "What changed",
			stays: true,
			givesWay: 2,
			least: 100,
			cell: ({ why }) => why,
		},
		...experiment.questions.map(
			({ name, asks }): GridColumn<OverviewVersion> => ({
				key: `on ${name}`,
				head: name,
				title: asks,
				holds: "mark",
				givesWay: 1,
				least: 40,
				cell: (version) => <ResultMark verdict={resultOn(version, name)} />,
			}),
		),
		{
			key: "state",
			cell: ({ decided }) => <DecidedTag decided={decided} />,
		},
		// the panel beside the list says it of the one open
		...(isAlone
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
const beforeMarks = ({ progress, unjudged }: OverviewVersion) =>
	progress ? (
		<Tag tone="wait">{progressWordsOf(progress)}</Tag>
	) : unjudged ? (
		<span className="xp-faint">not judged</span>
	) : undefined;

/** The newest versions listed before the rest wait behind "+n earlier". */
const NEWEST = 10;

/** Those listed, newest first: the newest, any kept, the one open and the original, wherever they stand; how many wait. */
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
				each.decided?.kind === "keep" ||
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
	return (
		<>
			<DataGrid
				component="VersionList"
				label="versions"
				columns={columnsOf(experiment, props.shown === undefined)}
				groups={[{ rows: isAll ? [...experiment.versions].reverse() : listed }]}
				keyOf={({ name }) => name}
				rowOf={(version) => {
					const place = version.original
						? undefined
						: placeOf(experiment, version);
					return {
						testId: `version-${version.name}`,
						isShown: version.name === props.shown,
						...acrossMarks(experiment, version),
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
		</>
	);
}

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
				<span>
					{experiment.phase === "running" && <LiveDot />} {experiment.phase}
				</span>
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
					onClick={() => onAddress(setupAddressOf(experiment.n))}
				>
					{countOf(experiment.cases, "case")}
				</button>
				<span title="what its replays cost">{dollarsOf(experiment.spent)}</span>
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
			{isAsking && (
				<div className="xp-block">
					<QuestionGrid questions={experiment.questions} />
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
