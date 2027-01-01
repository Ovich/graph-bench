// An experiment in panels: its versions, the version chosen, the case chosen. The address says which are open; the window
// says how many stand side by side. Read-only (node-replay#D14).
import {
	type ComparisonDetail,
	type ExperimentListed,
	type OverviewExperiment,
	type OverviewVersion,
	type PairDetail,
	type PairRow,
	type UntriedCase,
	versionMissOf,
} from "@graph-bench/contracts";
import {
	type CSSProperties,
	Fragment,
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useReducer,
	useRef,
	useState,
} from "react";
import { nextIsAnEntry } from "../lib/browser-history";
import { readJson } from "../lib/read-json";
import { isNotThere, ReadProblem } from "../lib/read-problem";
import { isTextField } from "../lib/text-field";
import { useTopLineEnd } from "../lib/top-line-end";
import { useRetriedRead } from "../lib/use-read-json";
import { useVersionedRead } from "../lib/versioned-read";
import { useCaseChoice } from "./case-list";
import { CaseAsked } from "./case-recorded";
import { everyVersionOf } from "./every-version";
import {
	caseOpenIn,
	type ExperimentPlace,
	experimentAddressOf,
	openedIn,
} from "./experiment-places";
import { judgingOf } from "./now-doing";
import { NowLine } from "./now-line";
import { OriginalPanel } from "./original-panel";
import { replayNameOf } from "./pair-answer";
import {
	type PairStanding,
	pairStandingsOf,
	replayPlacesOf,
} from "./pair-standing";
import { PairView } from "./pair-view";
import { type OpenRows, usePanelTurn } from "./panel-turn";
import { type DrawnPanels, Panels, tracksOf } from "./panels";
import {
	panesAt,
	panesOpen,
	placeAbove,
	usePanelShares,
	useRoom,
	useVersionFolded,
} from "./panes";
import { decidingFirst, questionsOf, verdictsOf } from "./questions";
import { HaltWords } from "./stage";
import { finalStepOf, isAskedAt } from "./steps";
import { Tag } from "./verdict-parts";
import { openingPlaceOf, placeOf, VersionsPanel } from "./version-list";
import { VersionMenu } from "./version-menu";
import { CloseButton, Steps, VersionPanel } from "./version-panel";
import { useNextOpened, useVersionStarted } from "./version-started";
import { waveOf } from "./wave-segments";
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
			? everyVersionOf(experiment).find((each) => each.name === detail.b)?.stage
			: undefined;
	const halt = stage?.halt;
	return (
		halt && (
			<p className="pair-halt">
				<HaltWords
					halt={halt}
					isJudgeAwaited={
						judgingOf(experiment, detail.b) === "waiting for a judge"
					}
				/>
			</p>
		)
	);
}

/** Where a place is read from: a version at its result; a comparison at the one that took it on, once a new wave is judged,
 * a pair of it open or not: it has the same pair, by the same name, and what stands around it is over every wave (D43). */
export function placeRead(
	experiment: OverviewExperiment,
	place: ExperimentPlace,
): ExperimentPlace {
	const later = experiment.comparisons.find(({ tookOn }) =>
		tookOn?.includes(place.comparison ?? 0),
	);
	if (later) return { ...place, comparison: later.n };
	const version = everyVersionOf(experiment).find(
		({ name }) => name === place.version,
	);
	const { pair, caseName, isConfirming } = place;
	const isCaseOpen = pair !== undefined || caseName !== undefined;
	const { confirming, confirmation, ...workedOn } = version ?? {};
	// a pair of the version alone is one of those it is worked on, whatever confirms it since
	const its = isConfirming
		? confirmation !== undefined
			? { experiment: experiment.n, comparison: confirmation }
			: confirming
				? place
				: undefined
		: undefined;
	const opens =
		its ??
		(version &&
			placeOf(
				experiment,
				isCaseOpen && !isConfirming ? (workedOn as OverviewVersion) : version,
			));
	return {
		...(opens ?? place),
		...(pair ? { pair } : {}),
		...(caseName ? { caseName } : {}),
	};
}

const pairNumberOf = (id: string) => Number(id.slice(1));

/** What a place left open was read from: the version whose result it was as it opened. */
interface ReadSoFar {
	/** By version, the side the person read it against last: it stays, whatever a later wave is against (D43). */
	sides: Readonly<Record<string, string>>;
	of: string;
	resultOf?: string | undefined;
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

/** The comparison a version is read on: the one its judges are at on a new rubric, else its result. */
const readOn = ({ judgedAnew, result }: OverviewVersion) =>
	judgedAnew ?? result;

/** Where a page left open reads from: opened on a version's result, it goes on with that version's result, on whichever
 * questions the next is judged, against the side it was read against (D43), a pair open or not. */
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
						: everyVersionOf(experiment).find(
								(each) => readOn(each) === comparison,
							)?.name,
			};
	const its =
		comparison === undefined
			? undefined
			: everyVersionOf(experiment).find(({ name }) => name === soFar.resultOf);
	const now = its && readOn(its);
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
			sides: shown ? { ...sides, [shown.b]: shown.a } : sides,
		},
	};
}

/** The row a place opens: a pair's, also by a replay's own name from before it was one of two (`p2` of `p1`); or the first
 * of the case it names (F21). */
export const rowOfPlace = (
	rows: readonly PairRow[],
	{ pair, caseName }: Pick<ExperimentPlace, "pair" | "caseName">,
): PairRow | undefined =>
	rows.find((each) => {
		if (caseName !== undefined) return each.case === caseName;
		if (pair === undefined) return false;
		const past = pairNumberOf(pair) - pairNumberOf(each.id);
		return past >= 0 && past < (each.replays?.length ?? 1);
	});

/** Where the version open is read from: its comparison, or its replays alone. */
const pathOf = ({
	experiment,
	comparison,
	version,
	isConfirming,
}: ExperimentPlace): string =>
	comparison === undefined
		? `/api/experiments/${experiment}/versions/${encodeURIComponent(version ?? "")}${isConfirming ? "/confirmation" : ""}`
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
		<div className="xp-where">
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
			{useTopLineEnd()}
		</div>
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
	/** The newest experiment, where it opened after this one ended. */
	next?: ExperimentListed | undefined;
	onAddress: (address: string) => void;
}) {
	const { experiment, next, onAddress } = props;
	/** Opened at its own address before any version: on the original, and still so as the first one joins, until the person
	 * goes elsewhere (runs-cases-waves#D18). */
	const [opensItself, setOpensItself] = useState(
		() => !experiment.versions.some((each) => !each.original),
	);
	const original = experiment.versions.find((each) => each.original)?.name;
	const place =
		opensItself && original && openedIn(props.place) === undefined
			? { experiment: experiment.n, version: original }
			: props.place;
	const room = useRoom();
	const frame = useRef<HTMLDivElement>(null);
	const [chosenStep, setChosenStep] = useState<string>();
	const { pair: _pair, caseName, ...version } = place;
	const caseOpen = caseOpenIn(place);
	const opened = openedIn(version);
	/** What is open, whatever it is read from: a version stays itself once its judges are asked. */
	const of = `${opened}`;
	/** V5-2: a version the experiment doesn't hold is said so, as `show exp:<n>/<version>` says it, never read. */
	const versionMiss =
		version.version === undefined
			? undefined
			: versionMissOf(
					{ ...experiment, versions: everyVersionOf(experiment) },
					version.version,
				);
	const soFar = useRef<ReadSoFar>(undefined);
	const [, readAgain] = useReducer((times: number) => times + 1, 0);
	const followed = placeFollowed(experiment, place, soFar.current);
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
	/** The comparison open, or the version before one: what the line at work runs of it. */
	const versionRead = everyVersionOf(experiment).find(
		({ name }) => name === detail?.b,
	);
	const lineOn =
		experiment.comparisons.find(({ n }) => n === detail?.comparison?.n) ??
		(detail?.isConfirming ? versionRead?.confirming : versionRead);
	const choice = useCaseChoice(
		of,
		detail?.pairs ?? NO_PAIRS,
		detail?.cases ?? NO_CASES,
		// of the original the list knows itself which no line asked for
		versionRead?.original ? undefined : (detail?.untried ?? NO_UNTRIED),
		experiment.everyCase,
	);
	const listed = choice.listed.flatMap(({ rows }) => rows);
	const answered = detail?.comparison?.files.reduce(
		(sum, file) => sum + file.answered,
		0,
	);
	const name = nameIn(experiment, version) ?? detail?.b;
	const row = rowOfPlace(detail?.pairs ?? NO_PAIRS, place);
	/** The pair to read; by its own address before the list says there is one. */
	const pair = row?.id ?? place.pair;
	const pairReading = useVersionedRead<PairDetail>(
		detail && pair ? `${path}/pairs/${encodeURIComponent(pair)}` : "",
		`${answered}/${row?.toReplay ?? ""}`,
	);

	const open = panesOpen(place);
	// beside a case, the versions are a menu of their names, and the version's panel may fold to a strip
	const hasMenu = open.length === 3 && room > 1;
	const [isFolded, setFolded] = useVersionFolded();
	const isVersionFolded = hasMenu && isFolded;
	const panes = panesAt(open, room).filter(
		(each) => !(isVersionFolded && each === "version"),
	);
	const { shares, lineAfter } = usePanelShares(panes);
	const lookFirst = usePanelTurn(frame, open, {
		...(name === undefined ? {} : { versions: name }),
		...(row === undefined ? {} : { version: row.id }),
	});
	const goTo = (
		next: ExperimentPlace,
		opening?: OpenRows,
		backTo?: keyof OpenRows,
	) => {
		lookFirst(opening, backTo);
		setOpensItself(false);
		onAddress(experimentAddressOf(next));
	};
	const latest = useRef("");
	latest.current = experimentAddressOf(place);
	/** Another version, or this one against another: read before it is shown. A case open is closed, as it was this one's. */
	const turnTo = async (pressed: ExperimentPlace) => {
		const next = openedFrom(experiment, pressed, soFar.current, name);
		const from = latest.current;
		const to = pathOf(next);
		const read = await readJson<ComparisonDetail>(to);
		// gone elsewhere meanwhile
		if (latest.current !== from) return;
		if ("value" in read) ahead.current = { path: to, detail: read.value };
		// the one the address names, which the page had gone on from: opened on purpose now, it stays
		if (experimentAddressOf(next) === from) {
			soFar.current = undefined;
			readAgain();
		}
		goToVersion(next);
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
	const isReading = () =>
		caseOpen !== undefined || isTextField(document.activeElement);
	const goToNext = () =>
		next && onAddress(experimentAddressOf(openingPlaceOf(next)));
	useNextOpened(experiment, next?.n, isReading, () => {
		nextIsAnEntry();
		goToNext();
	});
	const offered = useVersionStarted(experiment, name, isReading, (started) => {
		wentAt.current = performance.now();
		nextIsAnEntry();
		openByName(started);
	});
	const closeDeepest = () => {
		const above = placeAbove(place);
		return above ? goTo(above) : onAddress("");
	};
	const stepPair = (by: 1 | -1) => {
		const next = pairAfter(listed, pair, by);
		if (next) goTo({ ...version, pair: next });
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
		const [first] = listed;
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
		if (id === pair) goTo(version);
		else goTo({ ...version, pair: id }, { version: id });
	};
	const onPair = useCallback((id: string) => pairPressed.current(id), []);

	const shown = everyVersionOf(experiment).find(
		(each) => each.name === detail?.b,
	);
	const versionPanel = () =>
		versionMiss ? (
			<MissingVersion
				name={version.version ?? ""}
				miss={versionMiss}
				onClose={() => goTo({ experiment: experiment.n })}
			/>
		) : detail && shown?.original ? (
			<OriginalPanel
				experiment={experiment}
				original={shown}
				detail={detail}
				choice={choice}
				pair={pair}
				onPair={onPair}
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
	const ownPairs =
		detail?.pairs.filter((each) => each.case === row?.case) ?? NO_PAIRS;
	const standings = useMemo(
		() =>
			detail &&
			pairStandingsOf(detail.pairs, {
				now: experiment.now,
				a: detail.a,
				b: detail.b,
				inRound: lineOn?.inRound,
			}),
		[detail, experiment.now, lineOn?.inRound],
	);
	/** `replay 2`, of the original's own two `replay 1 · replay 2`. */
	const replaysNamed = (row && replayPlacesOf(ownPairs).get(row.id))
		?.map(replayNameOf)
		.join(" · ");
	const caseRecorded = detail?.cases.find(
		(each) => each.case === row?.case,
	)?.recorded;
	const casePanel = () => (
		<>
			{detail && (
				<header className="xp-top" data-component="CaseHead" tabIndex={-1}>
					{row && (
						<code>
							{row.case} · {replaysNamed}
						</code>
					)}
					{row && (
						<Tag>
							{pairStateOf(row, {
								wave: waveOf(row, detail.pairs, versionRead?.waves) || 1,
								standing: standings?.get(row.id),
								hasFailed: Boolean(read?.a?.failed ?? read?.b?.failed),
							})}
						</Tag>
					)}
					<Steps
						at={listed.findIndex((each) => each.id === pair)}
						of={listed.length}
						what="replay"
						closes="case"
						onStep={stepPair}
						onClose={closeDeepest}
					/>
				</header>
			)}
			{caseRecorded && (
				<CaseAsked
					shows={
						experiment.everyCase.find((each) => each.case === row?.case)?.shows
					}
					recorded={caseRecorded}
				/>
			)}
			{detail && <PairHead experiment={experiment} detail={detail} />}
			{detail && caseName !== undefined && !row ? (
				<Note>
					{name} was not replayed on {caseName}.
				</Note>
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
					isAsked={detail.comparison !== undefined && !row?.toReplay}
					replays={row?.replays}
					questions={questionsOf(detail)}
				/>
			) : pairReading && "problem" in pairReading ? (
				<Note>{pairReading.problem}</Note>
			) : (
				<Loading what="reading the replay…" />
			)}
		</>
	);
	const drawn: DrawnPanels = {
		versions: {
			of: `${experiment.n}`,
			draw: () => (
				<VersionsPanel
					experiment={experiment}
					shown={open.length > 1 ? name : undefined}
					onPlace={openVersion}
					// pressed as the page went to it by itself: the press meant to open it
					onShown={() => {
						if (performance.now() - wentAt.current > WENT_BY_ITSELF_MS)
							closeDeepest();
					}}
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
									name: row ? `${row.case} · ${replaysNamed}` : caseOpen,
								},
							]
						: []),
				]}
			/>
			<NowLine
				experiment={experiment}
				offered={offered}
				shown={name}
				onVersion={openByName}
				next={next && { n: next.n, onGo: goToNext }}
			/>
			<div
				className="xp-panels"
				ref={frame}
				style={
					{
						"--xp-tracks": `${hasMenu ? "72px " : ""}${isVersionFolded ? "44px " : ""}${tracksOf(shares)}`,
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
				<Panels {...{ open, panes, shares, lineAfter, drawn }} />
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

/** How far a pair is, beside its name: `wave 2 · judged`, of the original's own `judged`, `with the judges`, `failed`. */
const pairStateOf = (
	row: PairRow,
	its: { wave: number; standing: PairStanding | undefined; hasFailed: boolean },
): string | undefined =>
	its.hasFailed && !row.toReplay
		? "failed"
		: row.toReplay ||
				row.onLaterRubric ||
				!row.readings.length ||
				row.readings.some(({ pending }) => pending)
			? its.standing
			: row.replays
				? "judged"
				: `wave ${its.wave} · judged`;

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
const NO_UNTRIED: UntriedCase[] = [];
const NO_CASES: ComparisonDetail["cases"] = [];
