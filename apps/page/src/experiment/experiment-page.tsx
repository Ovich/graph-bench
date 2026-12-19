// An experiment in panels: its versions, the version chosen, the case chosen. The address says which are open; the window
// says how many stand side by side. Read-only (node-replay#D14).
import type {
	ComparisonDetail,
	OverviewExperiment,
	PairDetail,
} from "@graph-bench/contracts";
import {
	type CSSProperties,
	Fragment,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { isNotThere, ReadProblem } from "../lib/read-problem";
import { isTextField } from "../lib/text-field";
import { useRetriedRead } from "../lib/use-read-json";
import { useVersionedRead } from "../lib/versioned-read";
import { useCaseChoice } from "./case-list";
import {
	type ExperimentPlace,
	experimentAddressOf,
	openedIn,
} from "./experiment-places";
import { PairView } from "./pair-view";
import {
	type Pane,
	panesAt,
	placeAbove,
	usePanelShares,
	useRoom,
} from "./panes";
import { finalStepOf, isAskedAt } from "./steps";
import { placeOf, VersionsPanel } from "./version-list";
import { Steps, VersionPanel } from "./version-panel";
import "./experiment-page.css";

/** Where an experiment opens when its address names no version: at the newest that has something to read. */
export const firstPlaceOf = (
	experiment: OverviewExperiment,
): ExperimentPlace | undefined =>
	experiment.versions
		.filter((each) => !each.original)
		.map((each) => placeOf(experiment, each))
		.findLast((place) => place !== undefined);

/** The place to read: a version once its judges are asked is its comparison, the same pair of it open. */
export function placeRead(
	experiment: OverviewExperiment,
	place: ExperimentPlace,
): ExperimentPlace {
	if (openedIn(place) === undefined)
		return firstPlaceOf(experiment) ?? { experiment: experiment.n };
	const version = experiment.versions.find(
		({ name }) => name === place.version,
	);
	const { pair } = place;
	return {
		...((version && placeOf(experiment, version)) ?? place),
		...(pair ? { pair } : {}),
	};
}

/** Where the version open is read from: its comparison, or its replays alone. */
const pathOf = ({
	experiment,
	comparison,
	version,
}: ExperimentPlace): string =>
	comparison === undefined
		? `/api/experiments/${experiment}/versions/${encodeURIComponent(version ?? "")}`
		: `/api/comparisons/${comparison}`;

/** The keys that step through the pairs: ↓ or j the next, ↑ or k the one before (GP1 GUI-10). */
const STEP_OF_KEY: Record<string, 1 | -1> = {
	ArrowDown: 1,
	j: 1,
	ArrowUp: -1,
	k: -1,
};

/** The pair one step on, as the cases are listed; none past either end. */
export const pairAfter = (
	pairs: readonly { id: string }[],
	current: string | undefined,
	by: 1 | -1,
): string | undefined =>
	pairs[pairs.findIndex((each) => each.id === current) + by]?.id;

/** The pair open: the one named, else the one already being read, else the first; one no longer listed gives way. */
export const pairShown = (
	listed: readonly { id: string }[],
	named: string | undefined,
	read: string | undefined,
): string | undefined =>
	listed.length
		? ([named, read].find((id) => listed.some((each) => each.id === id)) ??
			listed[0]?.id)
		: named;

/** Where this is, each step of it a way back. */
export function Crumbs(props: {
	steps: { name: ReactNode; onGo?: () => void }[];
}) {
	return (
		<nav
			className="xp-crumbs"
			aria-label="where this is"
			data-component="Crumbs"
		>
			{props.steps.map(({ name, onGo }, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a place's steps keep their order
				<Fragment key={at}>
					{at > 0 && <span aria-hidden="true">›</span>}
					{onGo ? (
						<button type="button" onClick={onGo}>
							{name}
						</button>
					) : (
						<span>{name}</span>
					)}
				</Fragment>
			))}
		</nav>
	);
}

function Panel(props: {
	pane: Pane;
	/** Changes with what is shown: it is then read from its top. */
	of: string;
	children: ReactNode;
}) {
	const panel = useRef<HTMLElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another thing shown starts at its top.
	useLayoutEffect(() => {
		panel.current?.scrollTo({ top: 0 });
	}, [props.of]);
	return (
		<section
			className="xp-panel"
			ref={panel}
			data-component="Panel"
			data-testid={`panel-${props.pane}`}
		>
			{props.children}
		</section>
	);
}

const Note = (props: { children: ReactNode }) => (
	<p className="xp-faint">{props.children}</p>
);

export function ExperimentPage(props: {
	experiment: OverviewExperiment;
	place: ExperimentPlace;
	liveSeq: number;
	onAddress: (address: string) => void;
}) {
	const { experiment, place, onAddress } = props;
	const room = useRoom();
	const [chosenStep, setChosenStep] = useState<string>();
	const goTo = (next: ExperimentPlace) => onAddress(experimentAddressOf(next));
	const { pair: named, ...version } = placeRead(experiment, place);
	const opened = openedIn(version);
	const path = opened === undefined ? undefined : pathOf(version);
	const { reading, retry } = useRetriedRead<ComparisonDetail>(
		path,
		props.liveSeq,
	);
	const detail = reading && "value" in reading ? reading.value : undefined;
	const choice = useCaseChoice(
		`${opened}`,
		detail?.pairs ?? NO_PAIRS,
		detail?.cases ?? NO_CASES,
	);
	const listed = choice.byCase.flatMap(([, rows]) => rows);
	const readFor = `${version.version ?? detail?.b} ${choice.chosen}`;
	const beingRead = useRef<{ readFor: string; pair?: string }>(undefined);
	const pair = pairShown(
		listed,
		named,
		beingRead.current?.readFor === readFor ? beingRead.current.pair : undefined,
	);
	useEffect(() => {
		if (listed.length) beingRead.current = { readFor, pair };
	});
	const answered = detail?.comparison?.files.reduce(
		(sum, file) => sum + file.answered,
		0,
	);
	const pairReading = useVersionedRead<PairDetail>(
		detail && pair ? `${path}/pairs/${encodeURIComponent(pair)}` : "",
		`${answered}`,
	);
	const panes =
		opened === undefined ? (["versions"] as Pane[]) : panesAt(place, room);
	const { shares, lineAfter } = usePanelShares(panes.length);
	const stepPair = (by: 1 | -1) => {
		const next = pairAfter(listed, pair, by);
		if (next) goTo({ ...version, pair: next });
		return next !== undefined;
	};
	const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
	onKey.current = (event) => {
		if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
		if (isTextField(event.target)) return;
		if (event.key === "Escape") {
			const above = placeAbove(place, room);
			return above ? goTo(above) : onAddress("");
		}
		const by = STEP_OF_KEY[event.key];
		if (by && panes.includes("case") && stepPair(by)) event.preventDefault();
	};
	useEffect(() => {
		const listen = (event: KeyboardEvent) => onKey.current(event);
		addEventListener("keydown", listen);
		return () => removeEventListener("keydown", listen);
	}, []);

	const problem = reading && "problem" in reading ? reading.problem : undefined;
	const versionPanel = () =>
		detail ? (
			<VersionPanel
				experiment={experiment}
				detail={detail}
				choice={choice}
				pair={panes.includes("case") ? pair : undefined}
				onAddress={onAddress}
			/>
		) : problem && isNotThere(problem) ? (
			<Note>
				{version.version
					? `No replay of ${version.version}.`
					: `No comparison ${version.comparison}.`}
			</Note>
		) : problem ? (
			<ReadProblem
				testId="comparison-problem"
				what={`${opened}`}
				problem={problem}
				onRetry={retry}
			/>
		) : (
			<Note>Reading…</Note>
		);
	const row = listed.findIndex((each) => each.id === pair);
	const read =
		pairReading && "value" in pairReading ? pairReading.value : undefined;
	const casePanel = () => (
		<>
			{detail && pair && (
				<header className="xp-top" data-component="CaseHead">
					<code>{detail.pairs.find((each) => each.id === pair)?.case}</code>
					<span className="xp-faint">{pair}</span>
					<Steps at={row} of={listed.length} what="pair" onStep={stepPair}>
						{room < 3 && (
							<button
								type="button"
								aria-label="close the case"
								title="Esc"
								onClick={() => goTo(version)}
							>
								×
							</button>
						)}
					</Steps>
				</header>
			)}
			{detail && read ? (
				<PairView
					key={pair}
					pair={read}
					a={detail.a}
					b={detail.b}
					node={detail.node?.name}
					final={finalOf(detail)}
					step={chosenStep}
					onStep={setChosenStep}
					onSample={onAddress}
					readings={listed[row]?.readings}
				/>
			) : (
				<Note>
					{pairReading && "problem" in pairReading
						? pairReading.problem
						: detail && !pair
							? "No case compared yet."
							: "Reading…"}
				</Note>
			)}
		</>
	);
	const drawn: Record<Pane, { of: string; draw: () => ReactNode }> = {
		versions: {
			of: `${experiment.n}`,
			draw: () => (
				<VersionsPanel
					experiment={experiment}
					shown={panes.length > 1 ? detail?.b : undefined}
					onAddress={onAddress}
				/>
			),
		},
		version: { of: `${detail?.b}`, draw: versionPanel },
		case: { of: `${opened}/${pair}`, draw: casePanel },
	};
	const caseName = detail?.pairs.find((each) => each.id === pair)?.case;
	const isShown = (pane: Pane) => panes.includes(pane);
	/** A step of the way down: where it goes back to, unless it is in sight. */
	const step = (pane: Pane, name: ReactNode, to: ExperimentPlace) => ({
		name,
		...(isShown(pane) ? {} : { onGo: () => goTo(to) }),
	});
	const top = { experiment: experiment.n };
	return (
		<div className="xp" data-testid="experiment-page">
			<Crumbs
				steps={[
					{ name: "Experiments", onGo: () => onAddress("") },
					step("versions", experiment.question, top),
					...(detail && (isShown("version") || isShown("case"))
						? [step("version", detail.b, version)]
						: []),
					...(isShown("case") && caseName
						? [{ name: `${caseName} ${pair}` }]
						: []),
				]}
			/>
			<div
				className="xp-panels"
				style={
					{
						"--xp-tracks": shares
							.map((share) => `minmax(0, ${share}fr)`)
							.join(" 9px "),
					} as CSSProperties
				}
			>
				{panes.map((pane, at) => (
					<Fragment key={pane}>
						{at > 0 && (
							// biome-ignore lint/a11y/useSemanticElements: a line the person moves, which no element is.
							<div
								className="xp-grip"
								role="separator"
								tabIndex={0}
								aria-orientation="vertical"
								aria-label={`width of the panel of ${panes[at - 1]}`}
								aria-valuemin={0}
								aria-valuemax={100}
								aria-valuenow={Math.round((shares[at - 1] ?? 0) * 100)}
								title="drag, or ← →; twice for the widths it began with"
								{...lineAfter(at - 1)}
							/>
						)}
						<Panel pane={pane} of={drawn[pane].of}>
							{drawn[pane].draw()}
						</Panel>
					</Fragment>
				))}
			</div>
		</div>
	);
}

/** The step finally seen and what is asked there, when it is another than the one improved. */
function finalOf({ experiment, comparison }: ComparisonDetail) {
	const step = finalStepOf(experiment);
	if (!step) return undefined;
	const readings = (comparison?.verdicts ?? [])
		.filter((each) => isAskedAt(step, each))
		.map(({ reading }) => reading);
	return { step, readings };
}

const NO_PAIRS: ComparisonDetail["pairs"] = [];
const NO_CASES: ComparisonDetail["cases"] = [];
