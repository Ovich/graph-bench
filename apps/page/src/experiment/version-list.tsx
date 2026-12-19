// An experiment's versions, the left panel: what each changed, a mark a question against the original, what became of it.
// The one shown stands beside it; one being replayed or judged says how far it is.
import type {
	OverviewExperiment,
	OverviewVersion,
	VersionProgress,
} from "@graph-bench/contracts";
import { useState } from "react";
import { countOf, dollarsOf } from "../lib/amount-words";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { experimentAddressOf, setupAddressOf } from "./experiment-places";
import { QuestionGrid } from "./question-grid";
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

/** What opens when a version is chosen: its result, else its newest comparison. */
export const openedWith = (
	{ comparisons }: OverviewExperiment,
	{ name, result }: OverviewVersion,
): number | undefined => result ?? comparisons.find(({ b }) => b === name)?.n;

function columnsOf(
	experiment: OverviewExperiment,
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
			width: "max-content",
			cell: ({ name, commit }) => (
				<code title={commit.slice(0, 7)}>{name}</code>
			),
		},
		{
			key: "what",
			head: "What changed",
			width: "minmax(100px, max-content)",
			cell: ({ why }) => why,
		},
		...experiment.questions.map(
			({ name, asks }): GridColumn<OverviewVersion> => ({
				key: `on ${name}`,
				head: name,
				title: asks,
				holds: "mark",
				cell: (version) =>
					!version.progress && <ResultMark verdict={resultOn(version, name)} />,
			}),
		),
		{
			key: "state",
			width: "max-content",
			cell: ({ decided, progress }) =>
				progress ? (
					<Tag tone="wait">{progressWordsOf(progress)}</Tag>
				) : (
					<DecidedTag decided={decided} />
				),
		},
		{
			key: "comparisons",
			head: "Comparisons",
			holds: "num",
			cell: ({ name, original }) =>
				!original && (comparisonsWith(experiment, name).length || ""),
		},
	];
}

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

export function VersionList(props: {
	experiment: OverviewExperiment;
	shown?: string;
	onVersion: (version: OverviewVersion) => void;
}) {
	const { experiment } = props;
	const [isAll, setAll] = useState(false);
	const { listed, earlier } = versionsListed(experiment.versions, props.shown);
	return (
		<>
			<DataGrid
				component="VersionList"
				label="versions"
				columns={columnsOf(experiment)}
				groups={[{ rows: isAll ? [...experiment.versions].reverse() : listed }]}
				keyOf={({ name }) => name}
				rowOf={(version) => ({
					testId: `version-${version.name}`,
					isShown: version.name === props.shown,
					...(!version.original && openedWith(experiment, version) !== undefined
						? { onOpen: () => props.onVersion(version) }
						: {}),
				})}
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

const stepOf = (name?: string) => name?.split("/").at(-1);

/** The panel: what the experiment asks, its key figures, its versions. */
export function VersionsPanel(props: {
	experiment: OverviewExperiment;
	shown?: string;
	onAddress: (address: string) => void;
}) {
	const { experiment, onAddress } = props;
	const [isAsking, setAsking] = useState(false);
	const { step, final } = experiment;
	const tried = experiment.versions.filter((each) => !each.original).length;
	return (
		<>
			<header className="xp-top" data-component="ExperimentHead">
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
				onVersion={(version) =>
					onAddress(
						experimentAddressOf({
							experiment: experiment.n,
							comparison: openedWith(experiment, version),
						}),
					)
				}
			/>
		</>
	);
}
