// An experiment in panels: its versions, the version chosen, the case chosen. The address says which are open; the window
// says how many stand side by side. Read-only (node-replay#D14).
import {
	type ComparisonDetail,
	type ConversationThere,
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
	useMemo,
	useRef,
	useState,
} from "react";
import { countOf } from "../lib/amount-words";
import { nextIsAnEntry } from "../lib/browser-history";
import { readJson } from "../lib/read-json";
import { isNotThere, ReadProblem } from "../lib/read-problem";
import { isTextField } from "../lib/text-field";
import { useRetriedRead } from "../lib/use-read-json";
import { useVersionedRead } from "../lib/versioned-read";
import { ON_LATER_RUBRIC, type Unanswered } from "./case-grid";
import { listedIn } from "./case-groups";
import { useCaseChoice } from "./case-list";
import { CaseAsked } from "./case-recorded";
import {
	caseOpenIn,
	type ExperimentPlace,
	experimentAddressOf,
	openedIn,
} from "./experiment-places";
import { NowLine } from "./now-line";
import { OriginalAnswers, originalRowOf } from "./original-answers";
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
import {
	decidingFirst,
	mainQuestionOf,
	questionsOf,
	verdictsOf,
} from "./questions";
import { HaltWords } from "./stage";
import { finalStepOf, isAskedAt } from "./steps";
import { Tag } from "./verdict-parts";
import { placeOf, VersionsPanel } from "./version-list";
import { VersionMenu } from "./version-menu";
import {
	CloseButton,
	Steps,
	unansweredIn,
	VersionPanel,
} from "./version-panel";
import { useVersionStarted } from "./version-started";
import { replaysIn, waveOf } from "./wave-segments";
import "./experiment-page.css";
import { Loading } from "../lib/loading";

/** The place to read: a version once its judges are asked is its comparison, the same pair of it open. */
/** So long after the page went to a version by itself, a press on its row still means to open it (runs-cases-waves#D40). */
const WENT_BY_ITSELF_MS = 1000;

/** Over a pair: what stopped its version's line, with who acts. Its case's marks say what they mean in their own tips. */
function PairHead(props: {
	experiment: OverviewExperiment;
	detail: ComparisonDetail;
}) {
	const { experiment, detail } = props;
	const stage =
		experiment.phase === "running"
			? experiment.versions.find((each) => each.name === detail.b)?.stage
			: undefined;
	const halt = stage?.halt;
	return (
		halt && (
			<p className="pair-halt">
				<HaltWords halt={halt} waiting={stage?.waiting} />
			</p>
		)
	);
}

/** Where a place is read from: a version at its result; a comparison at the one that took it on, once a new wave is judged,
 * but with a pair of it open, which is read on where it was. */
export function placeRead(
	experiment: OverviewExperiment,
	place: ExperimentPlace,
): ExperimentPlace {
	const later = experiment.comparisons.find(({ tookOn }) =>
		tookOn?.includes(place.comparison ?? 0),
	);
	if (later && caseOpenIn(place) === undefined)
		return { ...place, comparison: later.n };
	const version = experiment.versions.find(
		({ name }) => name === place.version,
	);
	const { pair, caseName } = place;
	return {
		...((version && placeOf(experiment, version)) ?? place),
		...(pair ? { pair } : {}),
		...(caseName ? { caseName } : {}),
	};
}

/** What a place left open was read from: the version whose result it was as it opened, and its comparison by now. */
interface ReadSoFar {
	/** By version, the side the person read it against last: it stays, whatever a later wave is against (D43). */
	sides: Readonly<Record<string, string>>;
	of: string;
	resultOf?: string | undefined;
	comparison?: number | undefined;
}

/** The comparison of the same version on the side it was read against, its newest there; as it is, never read before. */
function onSideRead(
	{ comparisons }: OverviewExperiment,
	comparison: number,
	sides: ReadSoFar["sides"],
): number {
	const there = comparisons.find(({ n }) => n === comparison);
	const side = there && sides[there.b];
	if (!side || there.a === side) return comparison;
	const kept = comparisons.find(
		({ a, b, isConfirming }) => b === there.b && a === side && !isConfirming,
	);
	return kept?.n ?? comparison;
}

/** Where a place pressed opens: another version on the side it was read against; the one open, `current`, where it says. */
export function openedFrom(
	experiment: OverviewExperiment,
	place: ExperimentPlace,
	soFar: ReadSoFar | undefined,
	current: string | undefined,
): ExperimentPlace {
	const { comparison } = place;
	return comparison === undefined || nameIn(experiment, place) === current
		? place
		: {
				...place,
				comparison: onSideRead(experiment, comparison, soFar?.sides ?? {}),
			};
}

/** Where a page left open reads from: opened on a version's result, it goes on with that version's result, on whichever
 * questions the next is judged, against the side it was read against (D43); with a pair open, it stays where it was read
 * (F40). */
export function placeFollowed(
	experiment: OverviewExperiment,
	place: ExperimentPlace,
	before: ReadSoFar | undefined,
): { read: ExperimentPlace; soFar: ReadSoFar } {
	const of = `${openedIn(place)}`;
	const { comparison } = place;
	const isSame = before?.of === of;
	const sides = before?.sides ?? {};
	const soFar: ReadSoFar = isSame
		? before
		: {
				of,
				sides,
				resultOf:
					comparison === undefined
						? undefined
						: experiment.versions.find(({ result }) => result === comparison)
								?.name,
			};
	const isPairOpen = caseOpenIn(place) !== undefined;
	const now =
		comparison === undefined
			? undefined
			: isPairOpen
				? soFar.comparison
				: experiment.versions.find(({ name }) => name === soFar.resultOf)
						?.result;
	const newest = placeRead(
		experiment,
		now === undefined ? place : { ...place, comparison: now },
	);
	// a comparison opened by itself is the person's choice of a side
	const isChosen = comparison !== undefined && !isSame;
	const read =
		newest.comparison === undefined || isChosen
			? newest
			: {
					...newest,
					comparison: onSideRead(experiment, newest.comparison, sides),
				};
	const shown = experiment.comparisons.find(({ n }) => n === read.comparison);
	return {
		read,
		soFar: {
			...soFar,
			comparison: read.comparison,
			sides: shown ? { ...sides, [shown.b]: shown.a } : sides,
		},
	};
}

/** The row a place opens: a pair's, or the first of the case it names (F21). */
export const rowOfPlace = (
	rows: readonly PairRow[],
	{ pair, caseName }: Pick<ExperimentPlace, "pair" | "caseName">,
	isOriginal: boolean,
): PairRow | undefined =>
	caseName !== undefined
		? rows.find((each) => each.case === caseName)
		: isOriginal
			? originalRowOf(rows, pair)
			: rows.find(({ id }) => id === pair);

/** Where the version open is read from: its comparison, or its replays alone. */
const pathOf = ({
	experiment,
	comparison,
	version,
}: ExperimentPlace): string =>
	comparison === undefined
		? `/api/experiments/${experiment}/versions/${encodeURIComponent(version ?? "")}`
		: `/api/comparisons/${comparison}`;

/** The keys that step through the pairs: ↓ or j the next, ↑ or k the one before (GP1 GUI-10); with none open, from row to
 * row, Enter opening the one it is on, or the first. */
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

/** How long after a read the bench did not answer it is asked again. */
const RETRY_MS = 2_000;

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
	const { pair: _pair, caseName, ...version } = props.place;
	const caseOpen = caseOpenIn(props.place);
	const opened = openedIn(version);
	/** What is open, whatever it is read from: a version stays itself once its judges are asked. */
	const of = `${opened}`;
	/** V5-2: a version the experiment doesn't hold is said so, as `show exp:<n>/<version>` says it, never read. */
	const versionMiss =
		version.version === undefined
			? undefined
			: versionMissOf(experiment, version.version);
	const soFar = useRef<ReadSoFar>(undefined);
	const followed = placeFollowed(experiment, props.place, soFar.current);
	soFar.current = followed.soFar;
	const path =
		opened === undefined || versionMiss ? undefined : pathOf(followed.read);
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
	/** One that is there and didn't answer takes nothing away: what was read stands until the next read (F40). */
	const problem =
		reading &&
		"problem" in reading &&
		(!lastRead || isNotThere(reading.problem))
			? reading.problem
			: undefined;
	const isUnanswered =
		reading !== undefined &&
		("problem" in reading
			? !isNotThere(reading.problem)
			: reading.failed !== undefined);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each answer that fails is asked again once.
	useEffect(() => {
		if (!isUnanswered) return;
		const again = setTimeout(retry, RETRY_MS);
		return () => clearTimeout(again);
	}, [reading, isUnanswered, retry]);
	const inOrder = useMemo(
		() => lastRead && decidingFirst(lastRead),
		[lastRead],
	);
	const detail = problem ? undefined : inOrder;
	const versionRead = experiment.versions.find(
		({ name }) => name === detail?.b,
	);
	const { stands } = versionRead ?? {};
	const { everyCase } = experiment;
	const standsByCase = useMemo(
		() =>
			new Map(
				everyCase?.flatMap(({ case: name }, at) => {
					const stand = stands?.[at];
					return stand ? [[name, stand] as const] : [];
				}),
			),
		[everyCase, stands],
	);
	const choice = useCaseChoice(
		of,
		detail?.pairs ?? NO_PAIRS,
		detail?.cases ?? NO_CASES,
		detail && mainQuestionOf(detail),
		versionRead?.inRound,
		standsByCase,
	);
	const listed = listedIn(choice.groups);
	const answered = detail?.comparison?.files.reduce(
		(sum, file) => sum + file.answered,
		0,
	);
	const name = nameIn(experiment, version) ?? detail?.b;
	/** The original's cases are read whole, its replays of one beside each other: they are stepped case by case. */
	const isOriginal =
		detail !== undefined &&
		experiment.versions.some((each) => each.original && each.name === name) &&
		version.comparison === undefined;
	const row = rowOfPlace(detail?.pairs ?? NO_PAIRS, props.place, isOriginal);
	/** The pair to read; by its own address before the list says there is one. */
	const pair = row?.id ?? props.place.pair;
	const pairReading = useVersionedRead<PairDetail>(
		detail && pair && !isOriginal
			? `${path}/pairs/${encodeURIComponent(pair)}`
			: "",
		`${answered}/${row?.toReplay ?? ""}`,
	);

	const hasVersions = experiment.versions.some((each) => !each.original);
	const open = panesOpen(props.place, hasVersions);
	// beside a case, the versions are a menu of their names, and the version's panel may fold to a strip
	const hasMenu = open.length === 3 && room > 1;
	const [isFolded, setFolded] = useVersionFolded();
	const isVersionFolded = hasMenu && isFolded;
	const panes = panesAt(open, room).filter(
		(each) => !(isVersionFolded && each === "version"),
	);
	const { shares, lineAfter } = usePanelShares(panes);
	/** Before any version, the row of the first panel is the conversation's. */
	const conversation = hasVersions
		? undefined
		: experiment.conversations?.find(({ cases }) =>
				cases.includes(row?.case ?? ""),
			)?.id;
	const opener = hasVersions ? name : conversation;
	const lookFirst = usePanelTurn(frame, open, {
		...(opener === undefined ? {} : { versions: opener }),
		...(row === undefined ? {} : { version: row.id }),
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
	const turnTo = async (pressed: ExperimentPlace) => {
		const next = openedFrom(experiment, pressed, soFar.current, name);
		const from = latest.current;
		const to = pathOf(next);
		const read = await readJson<ComparisonDetail>(to);
		// gone elsewhere meanwhile
		if (latest.current !== from) return;
		if ("value" in read) ahead.current = { path: to, detail: read.value };
		goToVersion(next);
	};
	/** The original's replays of a conversation, the first of them opened: its pairs are read for it. */
	const openAnswers = async (there: ConversationThere) => {
		const from = latest.current;
		const original = {
			experiment: experiment.n,
			version: experiment.versions.find((each) => each.original)?.name,
		};
		const to = pathOf(original);
		const read = await readJson<ComparisonDetail>(to);
		if (latest.current !== from || !("value" in read)) return;
		const first = read.value.pairs.find((each) =>
			there.cases.includes(each.case),
		);
		if (!first) return;
		ahead.current = { path: to, detail: read.value };
		goTo({ ...original, caseName: first.case }, { versions: there.id });
	};
	const openVersion = (pressed: ExperimentPlace) =>
		goToVersion(openedFrom(experiment, pressed, soFar.current, name));
	const goToVersion = (next: ExperimentPlace) => {
		const opening = nameIn(experiment, next);
		goTo(next, opening === undefined ? {} : { versions: opening });
	};
	/** A version by its name alone: from its first replays, before there is anything to read of it. */
	const openByName = (its: string) =>
		openVersion({ experiment: experiment.n, version: its });
	const wentAt = useRef(Number.NEGATIVE_INFINITY);
	const offered = useVersionStarted(
		experiment,
		name,
		() => caseOpen !== undefined || isTextField(document.activeElement),
		(started) => {
			wentAt.current = performance.now();
			nextIsAnEntry();
			openByName(started);
		},
	);
	const closeDeepest = () => {
		const above = placeAbove(props.place, hasVersions);
		return above ? goTo(above) : onAddress("");
	};
	/** What the case panel steps through: the pairs listed; of the original, each case by its first replay, in the order
	 * the conversations are listed in while no version is there. */
	const placeListed = (each: PairRow) =>
		(experiment.conversations ?? []).findIndex(({ cases }) =>
			cases.includes(each.case),
		);
	const steps = isOriginal
		? firstOfEach(listed).toSorted((a, b) => placeListed(a) - placeListed(b))
		: listed;
	const stepped = isOriginal
		? steps.find((each) => each.case === row?.case)?.id
		: pair;
	/** Where a row listed opens: its pair; of the original, its case, all its replays there (F21). */
	const placeOfRow = (id: string): ExperimentPlace => {
		const shown = isOriginal && listed.find((each) => each.id === id);
		return shown
			? { ...version, caseName: shown.case }
			: { ...version, pair: id };
	};
	const stepPair = (by: 1 | -1) => {
		const next = pairAfter(steps, stepped, by);
		if (next) goTo(placeOfRow(next));
		return next !== undefined;
	};
	/** The keyboard on the row one step on of the pairs listed, the first where it is on none. */
	const stepRow = (by: 1 | -1) => {
		const rows = [
			...(frame.current?.querySelectorAll<HTMLElement>(
				'[data-pane="version"] [data-pair]',
			) ?? []),
		];
		const next = rows[rows.findIndex((each) => each.matches(":focus")) + by];
		next?.focus();
		return next !== undefined;
	};
	const onKey = useRef<(event: KeyboardEvent) => void>(() => {});
	onKey.current = (event) => {
		if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
		if (isTextField(event.target)) return;
		if (event.key === "Escape") return closeDeepest();
		const by = STEP_OF_KEY[event.key];
		if (by && (caseOpen ? stepPair(by) : stepRow(by))) event.preventDefault();
		const [first] = steps;
		if (event.key === "Enter" && event.target === document.body && !caseOpen)
			if (first) pairPressed.current(first.id);
	};
	useEffect(() => {
		const listen = (event: KeyboardEvent) => onKey.current(event);
		addEventListener("keydown", listen);
		return () => removeEventListener("keydown", listen);
	}, []);
	const pairPressed = useRef<(id: string) => void>(() => {});
	pairPressed.current = (id) => {
		const pressed = placeOfRow(id);
		const isOpen = pressed.caseName
			? pressed.caseName === row?.case
			: id === pair;
		if (isOpen) goTo(version);
		else goTo(pressed, { version: id });
	};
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
		`${of}/${caseOpen}`,
		pairReading && "value" in pairReading ? pairReading.value : undefined,
	);
	const ownReplays =
		detail?.pairs.filter((each) => each.case === row?.case) ?? NO_PAIRS;
	const caseRecorded = detail?.cases.find(
		(each) => each.case === row?.case,
	)?.recorded;
	const casePanel = () => (
		<>
			{detail && (
				<header className="xp-top" data-component="CaseHead" tabIndex={-1}>
					{row && (
						<code>
							{row.case} ·{" "}
							{isOriginal
								? countOf(replaysIn(ownReplays), "replay")
								: `replay ${ownReplays.indexOf(row) + 1}`}
						</code>
					)}
					{row && !isOriginal && (
						<Tag>
							{pairStateOf(row, {
								wave: waveOf(row, detail.pairs, versionRead?.waves) || 1,
								unanswered: unansweredIn(experiment, detail),
								hasFailed: Boolean(read?.a?.failed ?? read?.b?.failed),
							})}
						</Tag>
					)}
					<Steps
						at={steps.findIndex((each) => each.id === stepped)}
						of={steps.length}
						what={isOriginal ? "case" : "pair"}
						closes="case"
						onStep={stepPair}
						onClose={closeDeepest}
					/>
				</header>
			)}
			{caseRecorded && <CaseAsked recorded={caseRecorded} />}
			{detail && <PairHead experiment={experiment} detail={detail} />}
			{detail && caseName !== undefined && !row ? (
				<Note>
					{name} was not replayed on {caseName}.
				</Note>
			) : detail && isOriginal ? (
				<OriginalAnswers
					key={row?.case}
					path={path ?? ""}
					replays={ownReplays}
					node={detail.node?.name}
					onSample={onAddress}
				/>
			) : detail && read ? (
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
					conversation={conversation}
					onAnswers={openAnswers}
					onPlace={openVersion}
					// pressed as the page went to it by itself: the press meant to open it
					onShown={() => {
						if (performance.now() - wentAt.current > WENT_BY_ITSELF_MS)
							closeDeepest();
					}}
					onAddress={onAddress}
				/>
			),
		},
		version: { of: `${detail?.b}`, draw: versionPanel },
		case: { of: `${of}/${caseOpen}`, draw: casePanel },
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
					...(open.includes("version")
						? [
								{
									name: name ?? opened,
									...(caseOpen ? { onGo: () => goTo(version) } : {}),
								},
							]
						: []),
					...(caseOpen
						? [
								{
									name:
										isOriginal && row
											? row.case
											: row
												? `${row.case} ${pair}`
												: caseOpen,
								},
							]
						: []),
				]}
			/>
			<NowLine
				experiment={experiment}
				offered={offered}
				onOffered={() => offered && openByName(offered)}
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

/** How far a pair is, beside its name: `wave 2 · judged`, `with the judges`, `failed`. */
const pairStateOf = (
	{ toReplay, onLaterRubric, readings }: PairRow,
	its: { wave: number; unanswered: Unanswered; hasFailed: boolean },
): string =>
	toReplay
		? "not replayed yet"
		: its.hasFailed
			? "failed"
			: onLaterRubric
				? ON_LATER_RUBRIC
				: !readings.length || readings.some(({ pending }) => pending)
					? its.unanswered
					: `wave ${its.wave} · judged`;

/** Each case's first pair, in the order they are listed. */
const firstOfEach = (pairs: ComparisonDetail["pairs"]) =>
	pairs.filter(
		(each, at) => pairs.findIndex(({ case: of }) => of === each.case) === at,
	);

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
