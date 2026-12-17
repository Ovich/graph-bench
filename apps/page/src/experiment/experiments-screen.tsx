// The Experiments screen: one experiment, where it stands, each comparison of two versions with what it found and what was
// decided, and the versions with their replies; what is opened stands beside the list. Read-only but for Pause and Continue
// (PD12, PD94).
import {
	type CalibrationSummary,
	type ComparisonDetail,
	type ExperimentComparisons,
	type ExperimentDetail,
	type ExperimentList,
	type ExperimentRound,
	type ExperimentSummary,
	ideasOf,
	type LabDetail,
} from "@graph-bench/contracts";
import { useEffect, useMemo, useRef, useState } from "react";
import { replyWordsOf } from "../lab";
import { countOf, dollarsOf } from "../lib/amount-words";
import { Explained } from "../lib/explained";
import { momentWordsOf } from "../lib/local-time";
import { Stays } from "../lib/side-by-side";
import { Fact, matchesFilter, ToolPage } from "../lib/tool-page";
import { useReadJson } from "../lib/use-read-json";
import { useChanges } from "./changes";
import { VersionTitle } from "./comparisons/baseline";
import { OpensCall } from "./comparisons/calls";
import { ComparisonPane, ComparisonTitle } from "./comparisons/comparison-pane";
import {
	ComparisonsList,
	type Found,
	isFound,
	Tally,
} from "./comparisons/comparisons-list";
import {
	type ComparisonRow,
	comparisonPathOf,
	type Held,
	inOrderMade,
	isUnchanged,
	rowOfVersion,
	rowsOf,
	sidesOf,
	useComparisons,
	versionOfRow,
	waitingOf,
} from "./comparisons/comparisons-reading";
import {
	OpensJudgeTexts,
	OpensRubric,
	type RubricKey,
	type Unfolded,
} from "./comparisons/rubric-line";
import { SAYS } from "./comparisons/says";
import { Standing } from "./comparisons/standing";
import { type Pointing, StepsGraph } from "./comparisons/steps-graph";
import {
	foldedSamplesOf,
	VersionComparisons,
} from "./comparisons/version-comparisons";
import { OpensVersion } from "./comparisons/version-name";
import { VersionsList } from "./comparisons/versions-list";
import {
	ExperimentHead,
	ExperimentPicker,
	type ExperimentsPick,
} from "./experiment-head";
import { IdeaPane } from "./idea-pane";
import {
	type CallLane,
	type ExperimentRows,
	experimentOfLab,
	experimentRowsOf,
	type IdeaRow,
	newestRoundOf,
	type RepliesFirst,
	triesOf,
} from "./idea-rows";
import { SetupStepper, StartPage } from "./start-page";
import "./experiments-screen.css";
import "./ideas.css";
import "./comparisons/comparisons.css";

/** A version, by one of its rounds; or a comparison, and the pair of it read over the whole window. */
interface ExperimentPlace {
	choose?: number;
	/** The person's calibration of its graders. */
	calibration?: true;
	round?: Pick<ExperimentRound, "variant" | "round"> & {
		try?: number;
		case?: true;
	};
	comparison?: {
		n: number;
		pair?: number;
		calibrating?: true;
		reads?: string;
	};
}

interface ExperimentsScreenProps {
	/** `exp:<n>` picked; none: the open experiment first, else the newest. */
	experimentId?: string;
	/** A lab outside any experiment picked. */
	labName?: string;
	liveSeq: number;
	/** What is open; neither, the list alone. */
	place: ExperimentPlace;
	onPlace: (place: ExperimentPlace & { experiment?: string }) => void;
	onPick: (pick: ExperimentsPick) => void;
	onOpenCall: (address: string) => void;
}

/** Before the list is read. */
export const EMPTY_LIST: ExperimentList = { experiments: [], labsOutside: [] };

/** The project's experiments, open first then newest (experiments#D35 (6)), and the labs outside any; re-read at each live seq. */
export function useExperimentList(liveSeq: number): ExperimentList {
	const reading = useReadJson<ExperimentList>("/api/experiments", liveSeq);
	if (!reading || !("value" in reading)) return EMPTY_LIST;
	const isOpen = (each: ExperimentSummary) => each.state !== "ended";
	return {
		...reading.value,
		experiments: [...reading.value.experiments].sort(
			(a, b) => Number(isOpen(b)) - Number(isOpen(a)),
		),
	};
}

export function ExperimentsScreen(props: ExperimentsScreenProps) {
	const list = useExperimentList(props.liveSeq);
	// `compare:<n>` alone does not say whose it is: the comparison does
	const alone = props.experimentId ? undefined : props.place.comparison;
	const asked = useReadJson<ComparisonDetail>(
		alone && comparisonPathOf(alone.n),
		0,
	);
	const experimentId =
		props.experimentId ??
		(alone
			? asked && "value" in asked
				? asked.value.experiment
				: undefined
			: props.labName
				? undefined
				: list.experiments[0]?.id);
	if (alone && !experimentId)
		return (
			<div className="f labs-reading" data-testid="comparison-reading">
				{asked && "problem" in asked
					? `compare:${alone.n} could not be read (${asked.problem})`
					: `reading compare:${alone.n}…`}
			</div>
		);
	const labName =
		experimentId === undefined
			? (props.labName ?? list.labsOutside[0])
			: undefined;
	if (experimentId)
		return (
			<ExperimentView
				{...props}
				experimentId={experimentId}
				experiments={list.experiments}
				labsOutside={list.labsOutside}
			/>
		);
	if (labName)
		return (
			<LabView
				key={labName}
				{...props}
				labName={labName}
				experiments={list.experiments}
				labsOutside={list.labsOutside}
			/>
		);
	return (
		<div className="empty" data-testid="no-experiment">
			<b>No experiment yet.</b>
			<br />
			<br />
			Your agent proposes one with its mandate; it opens on your yes.
		</div>
	);
}

type ViewProps = ExperimentsScreenProps & {
	experimentId: string;
	experiments: ExperimentSummary[];
	labsOutside: string[];
};

function ExperimentView(props: ViewProps) {
	const reading = useReadJson<ExperimentDetail>(
		`/api/experiments/${encodeURIComponent(props.experimentId)}`,
		props.liveSeq,
	);
	if (!reading)
		return (
			<div className="f labs-reading" data-testid="experiment-reading">
				reading the experiment…
			</div>
		);
	if ("problem" in reading)
		return (
			<div className="f labs-reading" data-testid="experiment-read-failed">
				{unreadWordsOf(props.experimentId, reading.problem)}
			</div>
		);
	// a draft opens on its own start page; once running, on this screen
	if (reading.value.state === "draft")
		return (
			<>
				<header className="hd xhd">
					<ExperimentPicker
						title={reading.value.question}
						experiments={props.experiments}
						labsOutside={props.labsOutside}
						picked={{ experiment: reading.value.id }}
						onPick={props.onPick}
					/>
				</header>
				<StartPage experiment={reading.value} beat={props.liveSeq} />
			</>
		);
	return (
		<OpenedExperiment
			key={props.experimentId}
			{...props}
			experiment={reading.value}
			unread={
				reading.failed && unreadWordsOf(props.experimentId, reading.failed)
			}
		/>
	);
}

const unreadWordsOf = (id: string, problem: string) =>
	`the experiment ${id} could not be read (${problem}); trying again`;

/** A lab outside any experiment: its variants, read as an experiment's ideas are. */
function LabView(props: Omit<ViewProps, "experimentId"> & { labName: string }) {
	const reading = useReadJson<LabDetail>(
		`/api/labs/${encodeURIComponent(props.labName)}`,
		props.liveSeq,
	);
	if (!reading)
		return (
			<div className="f labs-reading" data-testid="lab-reading">
				reading the lab…
			</div>
		);
	if ("problem" in reading)
		return (
			<div className="f labs-reading" data-testid="lab-read-failed">
				the lab {props.labName} could not be read ({reading.problem}); trying
				again
			</div>
		);
	return (
		<OpenedExperiment
			{...props}
			experimentId=""
			lab={reading.value}
			experiment={experimentOfLab(reading.value)}
		/>
	);
}

/** What the lab may send now, said for the human. */
function labStandingOf(
	lab: LabDetail,
	open: ExperimentSummary | undefined,
): string {
	if (open?.state === "budget reached")
		return `${open.id}'s budget is reached: nothing more is sent under it`;
	if (open?.state === "draft")
		return `${open.id} is a draft: sends wait for your yes`;
	if (open) return `what it sends now goes under ${open.id}`;
	if (lab.error) return "its call failed: it has no original to send";
	return "outside any experiment: only the original context, three times, and asks";
}

function LabHead(props: ViewProps & { lab: LabDetail }) {
	const { lab } = props;
	const { source } = lab;
	return (
		<header className="hd xhd" data-testid="lab-head">
			<ExperimentPicker
				title={lab.name}
				experiments={props.experiments}
				labsOutside={props.labsOutside}
				picked={{ lab: lab.name }}
				onPick={props.onPick}
			/>
			<span className="grow" />
			<span className="xlast">
				{source.from === "variant"
					? `a lab opened from v:${source.variant}`
					: source.from === "request"
						? `a lab opened from the request ${source.file}`
						: source.from === "new"
							? "a lab written by hand"
							: "a lab on one recorded call"}
			</span>
		</header>
	);
}

/** A lab's one line: what it sent, how true it is to its call, what it may send. */
function LabFacts(props: {
	lab: LabDetail;
	rows: ExperimentRows;
	experiments: ExperimentSummary[];
}) {
	const { lab, rows } = props;
	const open = props.experiments.find((each) => each.state !== "ended");
	const differs = lab.match?.verdict === "differs";
	return (
		<>
			<Fact
				lead
				value={rows.tryCount - rows.lost}
				label={`${rows.tryCount - rows.lost === 1 ? "sample" : "samples"} of ${countOf(lab.variantCount, "version")}`}
			/>
			<Fact value={dollarsOf(lab.spent)} label="spent" testId="lab-spent" />
			{lab.match && (
				<Fact
					value={differs ? "differs" : lab.match.verdict}
					label={
						lab.match.verdict === "differs"
							? `from its call by ${lab.match.byTokens} tokens: something is missing (tools, system, thinking)`
							: lab.match.verdict === "matches"
								? "its recorded call"
								: lab.match.why
					}
					tone={differs ? "warn" : undefined}
					testId="lab-match"
				/>
			)}
			{lab.note && <Fact value="approximate" label="" title={lab.note} />}
			<span className="fact" data-testid="lab-standing">
				{labStandingOf(lab, open)}
			</span>
			{lab.error && (
				<Fact value="its call failed:" label={lab.error} tone="err" />
			)}
		</>
	);
}

type Tab = "comparisons" | "versions";
/** A line of whichever list is shown. */
type Shown =
	| { key: string; compared: ComparisonRow }
	| { key: string; version: IdeaRow };

function OpenedExperiment(
	props: ViewProps & {
		experiment: ExperimentDetail;
		lab?: LabDetail;
		/** The read after the one shown failed, in words. */
		unread?: string;
	},
) {
	const { experiment, lab, place } = props;
	// opened by a comparison's address the place does not name its experiment, and a version's needs it to be read again
	const goTo = (next: ExperimentPlace) =>
		props.onPlace(lab ? next : { experiment: experiment.id, ...next });
	// the replies are searched where they are: none comes with the experiment
	const [words, setWords] = useState("");
	const found = useReadJson<{ variant: string; replies: number }[]>(
		words && !lab
			? `/api/experiments/${encodeURIComponent(experiment.id)}/found?words=${encodeURIComponent(words)}`
			: undefined,
		props.liveSeq,
	);
	const foundIn = found && "value" in found ? found.value : undefined;
	const compared = useComparisons(experiment);
	const isEnded = experiment.state === "ended";
	const read = compared && "value" in compared ? compared.value : undefined;
	const held: Held | undefined = useMemo(
		() => read && { ...read, isEnded },
		[read, isEnded],
	);
	const named = useMemo(
		() =>
			ideasOf(experiment).flatMap((idea) =>
				idea.why || !idea.cases[0]
					? []
					: [{ lab: idea.cases[0].lab, variant: idea.cases[0].variant }],
			),
		[experiment],
	);
	const changes = useChanges(named);
	const rows = useMemo(
		() => experimentRowsOf(experiment, changes),
		[experiment, changes],
	);
	const versions = [
		...(held ? inOrderMade(held, rows.ideas) : rows.ideas),
		...(rows.original ? [rows.original] : []),
	];
	// pressed in the tallies: only what ended so
	const [ended, setEnded] = useState<Found>();
	const comparisons = held
		? rowsOf(held).filter((row) => !ended || isFound(row.comparison, ended))
		: [];
	const [chosenTab, setTab] = useState<Tab>();
	const [first, setFirst] = useState<RepliesFirst>({ kind: "newest" });
	const [pointedAt, setPointedAt] = useState<{ n?: number; now?: boolean }>({});
	const pointing: Pointing = {
		at: pointedAt.n,
		now: pointedAt.now,
		to: (n, now) => setPointedAt({ n, now }),
	};
	// one that waits for the human is unfolded by itself, where rows stay in sight under it
	const [unfolded, setUnfolded] = useState<Unfolded>(() => ({
		proposed: window.innerHeight > 610,
	}));
	const openRubric = (key: RubricKey | undefined = held?.rubrics.at(-1)?.n) => {
		if (key === undefined) return;
		setTab("comparisons");
		setUnfolded({ ...unfolded, [key]: true });
		// once it is drawn
		requestAnimationFrame(() =>
			document
				.querySelector(`[data-rubric="${key}"]`)
				?.scrollIntoView({ block: "nearest" }),
		);
	};
	// a row pressed is read from its top; an address that came otherwise (typed, Back, a link) names one call of it
	const pressed = useRef<string>(undefined);
	const addressed =
		place.round?.variant === pressed.current || place.round?.case
			? undefined
			: place.round;
	useEffect(() => {
		if (place.round?.variant !== pressed.current && !place.round?.case)
			pressed.current = undefined;
	}, [place.round]);
	// what is typed is looked for in the replies, and only the versions have some; a version's address opens on its line
	const tab: Tab =
		words || !held
			? "versions"
			: (chosenTab ??
				(comparisons.length && !addressed ? "comparisons" : "versions"));
	const openVersion = (
		row: IdeaRow | undefined,
		replies: RepliesFirst = { kind: "newest" },
	) => {
		// while words are looked for, it opens on its first case that holds them
		const hit = row?.variants.find((variant) =>
			foundIn?.some((each) => each.variant === variant),
		);
		if (row && hit && words) return openFound(row, hit);
		setFirst(replies);
		const round = row && newestRoundOf(row);
		pressed.current = round?.variant;
		goTo({ round });
	};
	/** A version on one of its cases, opened and in sight. */
	const openFound = (row: IdeaRow, variant: string) => {
		const round = row.rounds.findLast((each) => each.variant === variant);
		if (!round) return;
		pressed.current = undefined;
		goTo({ round: { variant, round: round.round } });
	};
	/** A case opened in a version's panel is a place of its own: Back closes it. */
	const openCase = (row: IdeaRow, lane: CallLane | undefined) => {
		const round = lane?.own.at(-1);
		goTo({
			round:
				lane && round
					? { variant: lane.variant, round: round.round, case: true }
					: newestRoundOf(row),
		});
	};
	const openKey = (key: string) =>
		held && openVersion(rowOfVersion(held, versions, key));
	/** `v:<variant>/t:<n>`: its version, its case opened on it, and it marked. */
	const openCall = (address: string) => {
		const [, variant, n] = /^v:([^/]+)\/t:(\d+)/.exec(address) ?? [];
		const round = versions
			.flatMap((row) => row.rounds)
			.findLast((each) => each.variant === variant);
		if (!variant || !round) return;
		setFirst({ kind: "newest" });
		pressed.current = undefined;
		goTo({
			round: { variant, round: round.round, try: Number(n) },
		});
	};
	// from the chart or a version, the list turns to where it is
	const openComparison = (n: number) => {
		setTab("comparisons");
		goTo({ comparison: { n } });
	};
	const calibrate = (n: number) =>
		goTo({ comparison: { n, calibrating: true } });
	const open = (shown: Shown | undefined) => {
		if (!shown) return goTo({});
		if ("version" in shown) return openVersion(shown.version);
		const { comparison, decision } = shown.compared;
		if (comparison) openComparison(comparison.n);
		else if (decision) openKey(decision.version);
	};
	const opened: Shown | undefined = place.comparison
		? asCompared(
				comparisons.find((row) => row.comparison?.n === place.comparison?.n),
			)
		: asVersion(
				versions.find((row) =>
					row.variants.includes(place.round?.variant ?? ""),
				),
			);
	return (
		<OpensRubric value={openRubric}>
			<OpensJudgeTexts
				value={(n) =>
					n === undefined
						? experiment.rubricProposed?.judge?.text
						: experiment.rubrics[n - 1]?.judge?.text
				}
			>
				{lab ? (
					<LabHead {...props} lab={lab} />
				) : (
					<ExperimentHead
						experiment={experiment}
						experiments={props.experiments}
						labsOutside={props.labsOutside}
						onPick={props.onPick}
						lastAt={experiment.state === "running" ? rows.lastAt : undefined}
						unread={props.unread}
						choose={place.choose}
						onHuman={
							held &&
							humanTargetOf(held, openComparison, calibrate, openRubric, () =>
								goTo({ calibration: true }),
							)
						}
					/>
				)}
				{!lab && experiment.setup.steps.length > 0 && (
					<SetupStepper experiment={experiment} beat={props.liveSeq} />
				)}
				<div className="toolwrap" data-testid="experiments-screen">
					<OpensVersion value={openKey}>
						<OpensCall value={openCall}>
							<ToolPage<Shown>
								name="experiments"
								facts={
									lab ? (
										<LabFacts
											lab={lab}
											rows={rows}
											experiments={props.experiments}
										/>
									) : (
										<ExperimentFacts
											experiment={experiment}
											rows={rows}
											cases={experiment.cases}
											onVersions={() => setTab("versions")}
											onLost={() => {
												const lost = versions.filter((row) => row.lost > 0);
												const at =
													opened && "version" in opened
														? lost.indexOf(opened.version)
														: -1;
												// the first with one, then at each press the next
												openVersion(
													lost[
														first.kind === "lost" ? (at + 1) % lost.length : 0
													],
													{ kind: "lost" },
												);
											}}
										/>
									)
								}
								placeholder="Find in samples"
								onFilter={(filter) => setWords(filter.trim())}
								onFilterEnter={() => {
									const hit = foundIn?.[0]?.variant;
									const row = versions.find((each) =>
										each.variants.includes(hit ?? ""),
									);
									if (row && hit) openFound(row, hit);
								}}
								items={(filter) =>
									tab === "comparisons"
										? comparisons.map((row) => ({
												key: row.key,
												compared: row,
											}))
										: versions
												.filter(
													(row) =>
														matchesFilter(
															filter,
															row.title,
															...row.variants,
															...(lab ? triesOf(lab, row.rounds) : []).map(
																replyWordsOf,
															),
														) ||
														row.variants.some((variant) =>
															foundIn?.some((each) => each.variant === variant),
														),
												)
												.map((row) => ({ key: row.key, version: row }))
								}
								keyOf={(shown) => shown.key}
								opened={opened}
								onOpen={open}
								pane={{
									label: "what is opened",
									start: 60,
									inside: opened && "version" in opened ? "case" : "pair",
									title: (shown) =>
										"version" in shown ? (
											<>
												<span className="cp-title">
													{held && versionOfRow(held, shown.version) ? (
														<VersionTitle
															held={held}
															of={versionOfRow(held, shown.version)?.key ?? ""}
														/>
													) : (
														shown.version.title
													)}
												</span>
											</>
										) : (
											held &&
											shown.compared.comparison && (
												<ComparisonTitle
													held={held}
													comparison={shown.compared.comparison}
												/>
											)
										),
									body: (shown, filter) =>
										"version" in shown ? (
											<IdeaPane
												key={shown.key}
												experiment={experiment}
												row={shown.version}
												sidesOf={(lane) =>
													held
														? sidesOf(held, versions, shown.version, lane)
														: shown.version.idea
															? [
																	{ words: "its parent" },
																	{ words: "original", variant: lane.lab },
																]
															: []
												}
												folded={held && foldedSamplesOf(held, shown.version)}
												about={(request) =>
													held ? (
														<VersionComparisons
															held={held}
															row={shown.version}
															onOpen={openComparison}
														>
															{request}
														</VersionComparisons>
													) : (
														request
													)
												}
												checks={rows.checks}
												find={filter}
												found={foundIn}
												first={first}
												named={addressed}
												openedCase={
													place.round?.case ? place.round.variant : undefined
												}
												onCase={(lane) => openCase(shown.version, lane)}
												onFirst={setFirst}
												onOpenCall={props.onOpenCall}
											/>
										) : (
											held &&
											shown.compared.comparison && (
												<ComparisonPane
													key={shown.key}
													held={held}
													comparison={shown.compared.comparison}
													checks={experiment.rubrics.at(-1)?.checks ?? []}
													pair={place.comparison?.pair}
													reads={place.comparison?.reads}
													onCalibrate={() =>
														place.comparison && calibrate(place.comparison.n)
													}
												/>
											)
										),
								}}
							>
								{(shown) => (
									<div className="cp">
										{held && (
											<>
												<div className="cp-top">
													<Standing
														held={held}
														experiment={experiment.id}
														onVersion={openKey}
														onComparison={openComparison}
														onCalibrate={calibrate}
													/>
													<StepsGraph
														held={held}
														pointing={pointing}
														opened={place.comparison?.n}
														onOpen={openComparison}
													/>
												</div>
												<nav className="cp-tabs">
													<button
														type="button"
														aria-pressed={tab === "comparisons"}
														disabled={words !== ""}
														onClick={() => setTab("comparisons")}
													>
														Comparisons <b>{held.comparisons.length}</b>
													</button>
													<button
														type="button"
														aria-pressed={tab === "versions"}
														onClick={() => setTab("versions")}
													>
														Versions <b>{rows.ideas.length}</b>
													</button>
													<span className="cp-grow" />
													{held.rubrics.length > 0 && (
														<span
															className="cp-link"
															data-testid="rubric-button"
														>
															<Explained
																says={SAYS.rubricButton}
																onPress={() => openRubric()}
															>
																rubric {held.rubrics.at(-1)?.n}
															</Explained>
														</span>
													)}
													{held.calibration && (
														<CalibrationLink
															calibration={held.calibration}
															onOpen={() => goTo({ calibration: true })}
														/>
													)}
													{words && foundIn ? (
														<FoundWords
															words={words}
															found={foundIn}
															versions={versions}
														/>
													) : (
														<Tally
															held={held}
															chosen={ended}
															onChoose={(next) => {
																setEnded(next);
																setTab("comparisons");
															}}
														/>
													)}
												</nav>
											</>
										)}
										{compared && "problem" in compared && (
											<p className="cp-none">
												its comparisons could not be read ({compared.problem});
												trying again
											</p>
										)}
										<Stays
											className="cp-rows"
											opened={opened?.key}
											settled={
												compared !== undefined ||
												experiment.comparisonsAt === undefined
											}
										>
											{held && tab === "comparisons" ? (
												<ComparisonsList
													held={held}
													rows={comparisons}
													versions={versions}
													opened={opened?.key}
													pointing={pointing}
													experiment={experiment.id}
													onOpen={(row) => open(asCompared(row))}
													unfolded={unfolded}
													onUnfold={setUnfolded}
												/>
											) : versions.length === 0 ? (
												<div
													className="empty"
													data-testid={
														lab ? "lab-no-round" : "experiment-no-round"
													}
												>
													Nothing sent yet.{" "}
													{lab
														? "Your agent sends it when its files are ready."
														: experiment.state === "draft"
															? "You agree the draft first."
															: "Your agent sends a lab under it."}
												</div>
											) : (
												<VersionsList
													held={held}
													rows={shown.flatMap((each) =>
														"version" in each ? [each.version] : [],
													)}
													opened={opened?.key}
													pointing={pointing}
													isSearched={words !== ""}
													onOpen={openVersion}
												/>
											)}
										</Stays>
									</div>
								)}
							</ToolPage>
						</OpensCall>
					</OpensVersion>
				</div>
			</OpensJudgeTexts>
		</OpensRubric>
	);
}

/** How many replies hold what is typed, and of how many versions; or that none does. */
function FoundWords(props: {
	words: string;
	found: { variant: string; replies: number }[];
	versions: IdeaRow[];
}) {
	const { words, found } = props;
	const replies = found.reduce((sum, each) => sum + each.replies, 0);
	const versions = props.versions.filter((row) =>
		found.some((each) => row.variants.includes(each.variant)),
	).length;
	return (
		<span className="cp-found-in" data-testid="found-words">
			{replies > 0
				? `“${words}” in ${countOf(replies, "sample")} of ${countOf(versions, "version")}`
				: `“${words}”: nothing found in the replies`}
		</span>
	);
}

const asCompared = (compared: ComparisonRow | undefined): Shown | undefined =>
	compared && { key: compared.key, compared };
const asVersion = (version: IdeaRow | undefined): Shown | undefined =>
	version && { key: version.key, version };

/** What happened, in one line: how much was sent and on what, what got no reply, what it cost of what was agreed. */
function ExperimentFacts(props: {
	experiment: ExperimentDetail;
	rows: ExperimentRows;
	/** Of the original and the versions with a recorded change. */
	/** The bench's count, as `show '@exp'` says it. */
	cases: { tried: number; of: number };
	/** Opens the next version with a try that got no reply. */
	onLost: () => void;
	onVersions: () => void;
}) {
	const { experiment, rows } = props;
	const versions = rows.ideas.length;
	const reached = experiment.spent >= experiment.budget;
	return (
		<>
			<Fact
				lead
				value={rows.tryCount - rows.lost}
				label={
					<Explained
						says={
							<>
								{SAYS.samples}
								{rows.firstAt && rows.lastAt && (
									<p className="f">
										sent {momentWordsOf(rows.firstAt)} to{" "}
										{momentWordsOf(rows.lastAt)}
									</p>
								)}
							</>
						}
					>
						{rows.tryCount - rows.lost === 1 ? "sample" : "samples"}
					</Explained>
				}
			/>
			{versions > 0 && props.cases.tried > 0 && (
				<Fact
					value={versions}
					label={
						<>
							<Explained says={SAYS.versions} onPress={props.onVersions}>
								{versions === 1 ? "version" : "versions"}
							</Explained>{" "}
							<span title="the most cases one version was tried on">
								on up to {countOf(props.cases.tried, "case")} each
							</span>
						</>
					}
				/>
			)}
			{rows.lost > 0 && (
				<span className="fact err">
					<button
						type="button"
						title="open the next version with one"
						onClick={props.onLost}
					>
						{rows.lost} failed
					</button>
				</span>
			)}
			<Fact
				value={
					<Explained says={SAYS.spent}>{dollarsOf(experiment.spent)}</Explained>
				}
				label={
					<>
						of{" "}
						<Explained
							says={
								experiment.spentHere === undefined
									? SAYS.budget
									: `${SAYS.budget} Of it ${dollarsOf(experiment.spentHere)} here: another experiment asks the same question.`
							}
						>
							{dollarsOf(experiment.budget)}
						</Explained>
					</>
				}
				tone={reached ? "err" : undefined}
				testId="experiment-budget"
			/>
			{experiment.runSpend.runs > 0 && (
				<Fact
					value={dollarsOf(experiment.runSpend.spent)}
					label={`for ${countOf(experiment.runSpend.runs, "graph run")}, outside the budget`}
					title={
						experiment.runSpend.unpriced
							? `${countOf(experiment.runSpend.unpriced, "run")} with a call no price covers`
							: undefined
					}
				/>
			)}
		</>
	);
}

/** What the state's "human needed" leads to: the decision's comparison, the judging left, else the proposed rubric. */
function humanTargetOf(
	held: ExperimentComparisons,
	openComparison: (n: number) => void,
	calibrate: (n: number) => void,
	openRubric: (key: RubricKey) => void,
	openCalibration: () => void,
): (() => void) | undefined {
	if (held.calibration?.state === "labelling") return () => openCalibration();
	const calibrating = held.comparisons.find(
		(each) => each.calibration && !each.calibration.found,
	);
	if (calibrating) return () => calibrate(calibrating.n);
	const n = waitingOf(held)[0]?.comparison;
	if (n !== undefined) return () => openComparison(n);
	if (held.rubricProposed) return () => openRubric("proposed");
	return undefined;
}

/** The calibration in a word beside the rubric: how far the labelling is, or what it found; it opens the calibration. */
function CalibrationLink(props: {
	calibration: CalibrationSummary;
	onOpen: () => void;
}) {
	const { state, labelled, trust, due } = props.calibration;
	const untrusted = Object.values(trust).filter(
		(each) => each === "not trusted",
	).length;
	const [word, kind] =
		state === "labelling" && labelled
			? [`${labelled.count} of ${labelled.of}`, "wait"]
			: state === "done"
				? untrusted
					? [`${untrusted} not trusted`, "bad"]
					: ["trusted", "ok"]
				: ["not calibrated", "wait"];
	return (
		<button
			type="button"
			className="cp-link cal-link"
			data-testid="calibration-button"
			title={due ? `due again: ${due}` : undefined}
			onClick={props.onOpen}
		>
			calibration{" "}
			<span className={`cal-tag ${due ? "wait" : kind}`}>
				{due ? "due again" : word}
			</span>
		</button>
	);
}
