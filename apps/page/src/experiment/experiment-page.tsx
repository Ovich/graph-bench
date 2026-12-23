// An experiment in panels: its versions, the version chosen, the case chosen. The address says which are open; the window
// says how many stand side by side. Read-only (node-replay#D14).
import {
	type ComparisonDetail,
	type OverviewExperiment,
	type PairDetail,
	type PairRow,
	versionMissOf,
} from "@graph-bench/contracts";
import {
	type CSSProperties,
	Fragment,
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { readJson } from "../lib/read-json";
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
import { MarksKey } from "./marks-key";
import { PairView } from "./pair-view";
import { type OpenRows, usePanelTurn } from "./panel-turn";
import {
	type Pane,
	panesAt,
	panesOpen,
	placeAbove,
	usePanelShares,
	useRoom,
	useVersionFolded,
} from "./panes";
import { questionsOf, verdictsOf } from "./questions";
import { HaltWords } from "./stage";
import { finalStepOf, isAskedAt } from "./steps";
import { placeOf, VersionsPanel } from "./version-list";
import { VersionMenu } from "./version-menu";
import { CloseButton, Steps, VersionPanel } from "./version-panel";
import "./experiment-page.css";
import { Loading } from "../lib/loading";

/** The place to read: a version once its judges are asked is its comparison, the same pair of it open. */
/** Over a pair: what stopped its version's line, with who acts; what its case's marks mean (T50). */
function PairHead(props: {
	experiment: OverviewExperiment;
	detail: ComparisonDetail;
	row?: PairRow | undefined;
}) {
	const { experiment, detail, row } = props;
	const stage =
		experiment.phase === "running"
			? experiment.versions.find((each) => each.name === detail.b)?.stage
			: undefined;
	const halt = stage?.halt;
	const summary = detail.cases.find((each) => each.case === row?.case);
	return (
		<>
			{halt && (
				<p className="pair-halt">
					<HaltWords halt={halt} waiting={stage?.waiting} />
				</p>
			)}
			{/* said from its first replay on: nothing under it moves when its judges answer */}
			<MarksKey
				a={detail.a}
				b={detail.b}
				deltaOn={summary?.deltas[0]?.reading ?? verdictsOf(detail)[0]?.reading}
			/>
		</>
	);
}

export function placeRead(
	experiment: OverviewExperiment,
	place: ExperimentPlace,
): ExperimentPlace {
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

/** Where this is, each step of it a way back; the last, where one is, takes the keyboard when the place opens from the
 * keyboard, its whole words in the heading under it, never in a tip over the crumbs (D1-12). */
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
					) : at === props.steps.length - 1 ? (
						<span aria-current="page" tabIndex={-1} data-read-whole-elsewhere>
							{name}
						</span>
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
	/** It is kept as it stands while another takes its room. */
	isShown: boolean;
	/** Changes with what is shown: it is then read from its top. */
	of: string;
	children: ReactNode;
}) {
	const { isShown } = props;
	const panel = useRef<HTMLElement>(null);
	const scrolled = useRef(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another thing shown starts at its top.
	useLayoutEffect(() => {
		scrolled.current = 0;
		panel.current?.scrollTo({ top: 0 });
	}, [props.of]);
	useLayoutEffect(() => {
		if (isShown) panel.current?.scrollTo({ top: scrolled.current });
	}, [isShown]);
	return (
		<section
			className="xp-panel"
			ref={panel}
			hidden={!isShown}
			onScroll={(event) => {
				if (isShown) scrolled.current = event.currentTarget.scrollTop;
			}}
			data-pane={props.pane}
			data-component="Panel"
			data-testid={`panel-${props.pane}`}
		>
			{props.children}
		</section>
	);
}

/** What was last read of a thing, until it is read from its new place: a version's, once its judges are asked. */
function useKept<Read>(of: string, read: Read | undefined): Read | undefined {
	const kept = useRef<{ of: string; read: Read }>(undefined);
	if (read !== undefined) kept.current = { of, read };
	return read ?? (kept.current?.of === of ? kept.current.read : undefined);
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
	const { experiment, onAddress } = props;
	const room = useRoom();
	const frame = useRef<HTMLDivElement>(null);
	const [chosenStep, setChosenStep] = useState<string>();
	const { pair, ...version } = props.place;
	const opened = openedIn(version);
	/** What is open, whatever it is read from: a version stays itself once its judges are asked. */
	const of = `${opened}`;
	/** V5-2: a version the experiment doesn't hold is said so, as `show exp:<n>/<version>` says it, never read. */
	const versionMiss =
		version.version === undefined
			? undefined
			: versionMissOf(experiment, version.version);
	const path =
		opened === undefined || versionMiss
			? undefined
			: pathOf(placeRead(experiment, version));
	const { reading, retry } = useRetriedRead<ComparisonDetail>(
		path,
		props.liveSeq,
	);
	/** What was read of a version before it was turned to: its panel is never blank on the way. */
	const ahead = useRef<{ path: string; detail: ComparisonDetail }>(undefined);
	const lastRead = useKept(
		of,
		reading && "value" in reading
			? reading.value
			: path !== undefined && ahead.current?.path === path
				? ahead.current.detail
				: undefined,
	);
	const problem = reading && "problem" in reading ? reading.problem : undefined;
	const detail = problem ? undefined : lastRead;
	const choice = useCaseChoice(
		of,
		detail?.pairs ?? NO_PAIRS,
		detail?.cases ?? NO_CASES,
	);
	const listed = choice.byCase.flatMap(([, rows]) => rows);
	const answered = detail?.comparison?.files.reduce(
		(sum, file) => sum + file.answered,
		0,
	);
	const row = detail?.pairs.find((each) => each.id === pair);
	const pairReading = useVersionedRead<PairDetail>(
		detail && pair ? `${path}/pairs/${encodeURIComponent(pair)}` : "",
		`${answered}/${row?.toReplay ?? ""}`,
	);
	const name = nameIn(experiment, version) ?? detail?.b;

	const open = panesOpen(props.place);
	// beside a case, the versions are a menu of their names, and the version's panel may fold to a strip
	const hasMenu = open.length === 3 && room > 1;
	const [isFolded, setFolded] = useVersionFolded();
	const isVersionFolded = hasMenu && isFolded;
	const panes = panesAt(props.place, room).filter(
		(each) => !(isVersionFolded && each === "version"),
	);
	const { shares, lineAfter } = usePanelShares(panes.length);
	const lookFirst = usePanelTurn(frame, open.length, {
		...(name === undefined ? {} : { versions: name }),
		...(pair === undefined ? {} : { version: pair }),
	});
	const goTo = (
		next: ExperimentPlace,
		opening?: OpenRows,
		backTo?: keyof OpenRows,
	) => {
		lookFirst(opening, backTo);
		onAddress(experimentAddressOf(next));
	};
	const latest = useRef("");
	latest.current = experimentAddressOf(props.place);
	/** Another version, or this one against another: read before it is shown. A case open is closed, as it was this one's. */
	const turnTo = async (next: ExperimentPlace) => {
		const from = latest.current;
		const to = pathOf(next);
		const read = await readJson<ComparisonDetail>(to);
		// gone elsewhere meanwhile
		if (latest.current !== from) return;
		if ("value" in read) ahead.current = { path: to, detail: read.value };
		openVersion(next);
	};
	const openVersion = (next: ExperimentPlace) => {
		const opening = nameIn(experiment, next);
		goTo(next, opening === undefined ? {} : { versions: opening });
	};
	const closeDeepest = () => {
		const above = placeAbove(props.place);
		return above ? goTo(above) : onAddress("");
	};
	const stepPair = (by: 1 | -1) => {
		const next = pairAfter(listed, pair, by);
		if (next) goTo({ ...version, pair: next });
		return next !== undefined;
	};
	const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
	onKey.current = (event) => {
		if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
		if (isTextField(event.target)) return;
		if (event.key === "Escape") return closeDeepest();
		const by = STEP_OF_KEY[event.key];
		if (by && pair && stepPair(by)) event.preventDefault();
	};
	useEffect(() => {
		const listen = (event: KeyboardEvent) => onKey.current(event);
		addEventListener("keydown", listen);
		return () => removeEventListener("keydown", listen);
	}, []);
	const pairPressed = useRef<(id: string) => void>(() => {});
	pairPressed.current = (id) =>
		id === pair
			? goTo(version)
			: goTo({ ...version, pair: id }, { version: id });
	const onPair = useCallback((id: string) => pairPressed.current(id), []);

	const versionPanel = () =>
		versionMiss ? (
			<MissingVersion
				name={version.version ?? ""}
				miss={versionMiss}
				onClose={() => goTo({ experiment: experiment.n })}
			/>
		) : detail ? (
			<VersionPanel
				experiment={experiment}
				detail={detail}
				choice={choice}
				pair={pair}
				onTurn={turnTo}
				onPair={onPair}
				onClose={() => goTo({ experiment: experiment.n })}
				onAddress={onAddress}
				{...(hasMenu ? { onFold: () => setFolded(true) } : {})}
			/>
		) : problem ? (
			<>
				<header className="xp-top" tabIndex={-1}>
					<code>{name ?? opened}</code>
					<span className="xp-steps">
						<CloseButton
							what="version"
							onClose={() => goTo({ experiment: experiment.n })}
						/>
					</span>
				</header>
				{isNotThere(problem) ? (
					<Note>
						{version.version
							? `No replay of ${version.version}.`
							: `No comparison ${version.comparison}.`}
					</Note>
				) : (
					<ReadProblem
						testId="comparison-problem"
						what={`${opened}`}
						problem={problem}
						onRetry={retry}
					/>
				)}
			</>
		) : (
			<>
				<header className="xp-top" tabIndex={-1}>
					<code>{name ?? opened}</code>
					<span className="xp-steps">
						<CloseButton
							what="version"
							onClose={() => goTo({ experiment: experiment.n })}
						/>
					</span>
				</header>
				<Loading what={`reading ${name ?? opened}…`} />
			</>
		);
	const read = useKept(
		`${of}/${pair}`,
		pairReading && "value" in pairReading ? pairReading.value : undefined,
	);
	const casePanel = () => (
		<>
			{detail && (
				<header className="xp-top" data-component="CaseHead" tabIndex={-1}>
					{row && <code>{row.case}</code>}
					<span className="xp-faint">{pair}</span>
					<Steps
						at={listed.findIndex((each) => each.id === pair)}
						of={listed.length}
						what="pair"
						closes="case"
						onStep={stepPair}
						onClose={() => goTo(version)}
					/>
				</header>
			)}
			{detail && <PairHead experiment={experiment} detail={detail} row={row} />}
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
					readings={row?.readings}
					isAsked={detail.comparison !== undefined}
					questions={questionsOf(detail)}
				/>
			) : pairReading && "problem" in pairReading ? (
				<Note>{pairReading.problem}</Note>
			) : (
				<Loading what="reading the pair…" />
			)}
		</>
	);
	const drawn: Record<Pane, { of: string; draw: () => ReactNode }> = {
		versions: {
			of: `${experiment.n}`,
			draw: () => (
				<VersionsPanel
					experiment={experiment}
					shown={open.length > 1 ? name : undefined}
					onPlace={openVersion}
					onShown={closeDeepest}
					onAddress={onAddress}
				/>
			),
		},
		version: { of: `${detail?.b}`, draw: versionPanel },
		case: { of: `${of}/${pair}`, draw: casePanel },
	};
	return (
		<div className="xp" data-testid="experiment-page">
			<Crumbs
				steps={[
					{ name: "Experiments", onGo: () => onAddress("") },
					{
						name: experiment.question,
						...(open.length > 1
							? { onGo: () => goTo({ experiment: experiment.n }) }
							: {}),
					},
					...(open.length > 1
						? [
								{
									name: name ?? opened,
									...(pair ? { onGo: () => goTo(version) } : {}),
								},
							]
						: []),
					...(pair ? [{ name: row ? `${row.case} ${pair}` : pair }] : []),
				]}
			/>
			<div
				className="xp-panels"
				ref={frame}
				style={
					{
						"--xp-tracks": `${hasMenu ? "72px " : ""}${isVersionFolded ? "44px " : ""}${shares
							.map((share) => `minmax(0, ${share}fr)`)
							.join(" 9px ")}`,
					} as CSSProperties
				}
			>
				{hasMenu && (
					<VersionMenu
						experiment={experiment}
						shown={name}
						onPlace={openVersion}
						onList={() => goTo(version, {}, "versions")}
					/>
				)}
				{isVersionFolded && (
					<div className="xp-fold-strip" data-component="VersionFold">
						<button
							type="button"
							title={`Open ${name}'s panel`}
							aria-label={`open ${name}'s panel`}
							data-testid="version-unfold"
							onClick={() => setFolded(false)}
						>
							▸
						</button>
						<code>{name}</code>
					</div>
				)}
				{open.map((pane) => {
					const at = panes.indexOf(pane);
					return (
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
									title="Drag, or press ← →, to resize. Double-click to reset."
									{...lineAfter(at - 1)}
								/>
							)}
							<Panel pane={pane} isShown={at >= 0} of={drawn[pane].of}>
								{drawn[pane].draw()}
							</Panel>
						</Fragment>
					);
				})}
			</div>
		</div>
	);
}

/** V5-2: the not-found state of a version the experiment doesn't hold: the words `show` says, a way back. */
function MissingVersion(props: {
	name: string;
	miss: string;
	onClose: () => void;
}) {
	return (
		<>
			<header className="xp-top" tabIndex={-1}>
				<code>{props.name}</code>
				<span className="xp-steps">
					<CloseButton what="version" onClose={props.onClose} />
				</span>
			</header>
			<p className="xp-faint" role="status" data-testid="version-missing">
				{props.miss}.
			</p>
		</>
	);
}

/** The version a place is of. */
const nameIn = (
	{ comparisons }: OverviewExperiment,
	{ version, comparison }: ExperimentPlace,
): string | undefined =>
	version ?? comparisons.find(({ n }) => n === comparison)?.b;

/** The step finally seen and what is asked there, when it is another than the one improved. */
function finalOf(detail: ComparisonDetail) {
	const step = finalStepOf(detail.experiment);
	if (!step) return undefined;
	const readings = verdictsOf(detail)
		.filter((each) => isAskedAt(step, each))
		.map(({ reading }) => reading);
	return { step, readings };
}

const NO_PAIRS: ComparisonDetail["pairs"] = [];
const NO_CASES: ComparisonDetail["cases"] = [];
