// The Experiments screen: one experiment, what happened in it on one line, every idea on a line of its own against the
// original context, and the one opened beside or under them. It opens on what waits for the person, else on the newest
// idea: never on a list alone. Read-only but for Pause and Continue (PD12, PD94).
import {
	awaitsPerson,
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
import { momentWordsOf } from "../lib/local-time";
import { NodeFilter } from "../lib/node-filter";
import { Fact, matchesFilter, ToolPage } from "../lib/tool-page";
import { useReadJson } from "../lib/use-read-json";
import { useChanges } from "./changes";
import {
	ExperimentHead,
	ExperimentPicker,
	type ExperimentsPick,
} from "./experiment-head";
import { IdeaPane } from "./idea-pane";
import {
	type ExperimentRows,
	experimentOfLab,
	experimentRowsOf,
	type IdeaRow,
	newestRoundOf,
	type RepliesFirst,
	type SortBy,
	sortedBy,
	triesOf,
} from "./idea-rows";
import { IdeasTable } from "./ideas-table";
import { workSpanWordsOf } from "./pauses";
import "./experiments-screen.css";
import "./ideas.css";

/** A round of the screen: its variant and its number in it. */
type ExperimentRoundRef = Pick<ExperimentRound, "variant" | "round">;

interface ExperimentsScreenProps {
	/** `exp:<n>` picked; none: the open experiment first, else the newest. */
	experimentId?: string;
	/** A lab outside any experiment picked. */
	labName?: string;
	liveSeq: number;
	/** The round whose idea is open; none: the Overview. */
	round?: ExperimentRoundRef;
	onRound: (round: ExperimentRoundRef | undefined) => void;
	onPick: (pick: ExperimentsPick) => void;
	onOpenCall: (address: string) => void;
}

const EMPTY_LIST: ExperimentList = { experiments: [], labsOutside: [] };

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
	const experimentId =
		props.experimentId ?? (props.labName ? undefined : list.experiments[0]?.id);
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

/** With this few ideas there is nothing to narrow. */
const IDEAS_FEW = 8;

/** When the person last had an experiment before them: this browser's, an ISO time. */
const lookedKeyOf = (id: string) => `gbench.looked.${id}`;

/** The time of the last look, kept as it was when this one began; this look is written when the page is hidden or left. */
function useLastLook(id: string, lastAt: string | undefined) {
	const [lookedAt] = useState(
		() => localStorage.getItem(lookedKeyOf(id)) ?? undefined,
	);
	const newest = useRef(lastAt);
	newest.current = lastAt;
	useEffect(() => {
		const keep = () => {
			if (newest.current) localStorage.setItem(lookedKeyOf(id), newest.current);
		};
		const onHide = () => {
			if (document.hidden) keep();
		};
		document.addEventListener("visibilitychange", onHide);
		return () => {
			document.removeEventListener("visibilitychange", onHide);
			if (!document.hidden) keep();
		};
	}, [id]);
	return lookedAt;
}

const standingOf = (row: IdeaRow) =>
	(row.idea ?? row.verdict)?.standing ?? "no verdict";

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

/** What the lab may send now, said for the person. */
function labStandingOf(
	lab: LabDetail,
	open: ExperimentSummary | undefined,
): string {
	if (open?.state === "budget reached")
		return `${open.id}'s budget is reached: nothing more is sent under it`;
	if (open?.state === "proposed")
		return `${open.id} is proposed: sends wait for your yes`;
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
				value={rows.tryCount}
				label={`${rows.tryCount === 1 ? "try" : "tries"} of ${countOf(lab.variantCount, "variant")}`}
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

function OpenedExperiment(
	props: ViewProps & {
		experiment: ExperimentDetail;
		lab?: LabDetail;
		/** The read after the one shown failed, in words. */
		unread?: string;
	},
) {
	const { experiment } = props;
	// the replies are searched where they are: none comes with the experiment
	const [words, setWords] = useState("");
	const found = useReadJson<{ variant: string; replies: number }[]>(
		words && !props.lab
			? `/api/experiments/${encodeURIComponent(experiment.id)}/found?words=${encodeURIComponent(words)}`
			: undefined,
		props.liveSeq,
	);
	const foundIn =
		found && "value" in found ? found.value.map(({ variant }) => variant) : [];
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
	const [sort, setSort] = useState<SortBy>("standing");
	const [first, setFirst] = useState<RepliesFirst>({ kind: "newest" });
	const lookedAt = useLastLook(experiment.id, rows.lastAt);
	const [standing, setStanding] = useState<string>();
	// Until the person picks, the page opens what waits for them, else the newest idea, and follows it; a pick, or a
	// closed pane, stays theirs.
	const [closed, setClosed] = useState(false);
	const { original } = rows;
	// what waits for the person is always first, an original's verdict too; else the original context, when it is most of what was sent
	const waits = rows.ideas[0]?.idea && awaitsPerson(rows.ideas[0].idea);
	const mostlyOriginal =
		original !== undefined &&
		((original.verdict && awaitsPerson(original.verdict)) ||
			(!waits && original.tryCount > (rows.tryCount * 2) / 3));
	const ideas = sortedBy(rows.ideas, sort);
	const order = original
		? mostlyOriginal
			? [original, ...ideas]
			: [...ideas, original]
		: ideas;
	// the one the page opens by itself is the same whatever the order
	const byItself = mostlyOriginal ? original : (rows.ideas[0] ?? original);
	const picked = order.find((row) =>
		row.variants.includes(props.round?.variant ?? ""),
	);
	const opened = picked ?? (closed ? undefined : byItself);
	// a row pressed is read from its top; an address that came otherwise (typed, Back, a link) names one call of it
	const pressed = useRef<string>(undefined);
	const addressed =
		props.round?.variant === pressed.current ? undefined : props.round;
	useEffect(() => {
		if (props.round?.variant !== pressed.current) pressed.current = undefined;
	}, [props.round]);
	const open = (
		row: IdeaRow | undefined,
		replies: RepliesFirst = { kind: "newest" },
	) => {
		setClosed(row === undefined);
		setFirst(replies);
		const round = row && newestRoundOf(row);
		pressed.current = round?.variant;
		props.onRound(round);
	};
	return (
		<>
			{props.lab ? (
				<LabHead {...props} lab={props.lab} />
			) : (
				<ExperimentHead
					experiment={experiment}
					experiments={props.experiments}
					labsOutside={props.labsOutside}
					onPick={props.onPick}
					lastAt={rows.lastAt}
					unread={props.unread}
				/>
			)}
			<div className="toolwrap" data-testid="experiments-screen">
				<ToolPage
					name="experiments"
					facts={
						props.lab ? (
							<LabFacts
								lab={props.lab}
								rows={rows}
								experiments={props.experiments}
							/>
						) : (
							<ExperimentFacts
								experiment={experiment}
								rows={rows}
								lookedAt={lookedAt}
								onLost={() => {
									const held = order.filter((row) => row.lost > 0);
									const at = opened ? held.indexOf(opened) : -1;
									// the first with one, then at each press the next
									open(
										held[first.kind === "lost" ? (at + 1) % held.length : 0],
										{
											kind: "lost",
										},
									);
								}}
							/>
						)
					}
					placeholder="Find"
					onFilter={(filter) => setWords(filter.trim())}
					extra={
						rows.ideas.length > IDEAS_FEW && (
							<NodeFilter
								nodes={rows.ideas.map(standingOf)}
								node={standing}
								all="All ideas"
								label="ideas of one standing"
								onNode={setStanding}
							/>
						)
					}
					items={(filter) =>
						order.filter(
							(row) =>
								(standing === undefined ||
									row === original ||
									standingOf(row) === standing) &&
								(matchesFilter(
									filter,
									row.title,
									...row.variants,
									row.idea?.found ?? "",
									...(props.lab ? triesOf(props.lab, row.rounds) : []).map(
										replyWordsOf,
									),
								) ||
									row.variants.some((variant) => foundIn.includes(variant))),
						)
					}
					keyOf={(row) => row.key}
					opened={opened}
					onOpen={(row) => open(row)}
					pane={{
						label: "the idea opened",
						start: 60,
						title: (row) => (
							<>
								<span>{row.title}</span>
								<small>
									{countOf(row.tryCount, "try", "tries")} on{" "}
									{countOf(row.lanes.length, "call")}
								</small>
							</>
						),
						body: (row, filter) => (
							<IdeaPane
								key={row.key}
								experiment={experiment}
								row={row}
								checks={rows.checks}
								find={filter}
								first={first}
								named={addressed}
								onFirst={setFirst}
								onOpenCall={props.onOpenCall}
							/>
						),
					}}
				>
					{(shown) =>
						order.length === 0 ? (
							<div
								className="empty"
								data-testid={props.lab ? "lab-no-round" : "experiment-no-round"}
							>
								Nothing sent yet.{" "}
								{props.lab
									? "Your agent sends it when its files are ready."
									: experiment.state === "proposed"
										? "You agree the mandate first; the original context may go a few times before."
										: "Your agent sends a lab under it."}
							</div>
						) : (
							<IdeasTable
								rows={rows}
								shown={shown}
								opened={opened?.key}
								lookedAt={lookedAt}
								sort={sort}
								onSort={setSort}
								onOpen={open}
							/>
						)
					}
				</ToolPage>
			</div>
		</>
	);
}

/** What happened, in one line: how much was sent and on what, what is new, what it cost of what was agreed. */
function ExperimentFacts(props: {
	experiment: ExperimentDetail;
	rows: ExperimentRows;
	lookedAt?: string;
	/** Opens the next idea with a try that got no reply. */
	onLost: () => void;
}) {
	const { experiment, rows, lookedAt } = props;
	const { ideas } = rows;
	const worked =
		rows.firstAt && rows.lastAt
			? workSpanWordsOf(
					Math.max(60_000, Date.parse(rows.lastAt) - Date.parse(rows.firstAt)),
				)
			: undefined;
	const fresh = lookedAt ? ideas.filter((row) => row.at > lookedAt).length : 0;
	const reached = experiment.spent >= experiment.budget;
	return (
		<>
			<Fact
				lead
				value={rows.tryCount}
				label={`${rows.tryCount === 1 ? "try" : "tries"}${worked ? ` in ${worked}` : ""}`}
			/>
			{experiment.calls.length > 0 && (
				<Fact
					value={ideas.length}
					label={`${ideas.length === 1 ? "idea" : "ideas"} on ${countOf(experiment.calls.length, "recorded call")}`}
				/>
			)}
			{fresh > 0 && lookedAt && (
				<Fact
					value={fresh}
					label={`new since you last looked, ${momentWordsOf(lookedAt)}`}
				/>
			)}
			{rows.lost > 0 && (
				<span className="fact err">
					<button
						type="button"
						title="open the next idea with one"
						onClick={props.onLost}
					>
						{rows.lost} got no reply
					</button>
				</span>
			)}
			<Fact
				value={dollarsOf(experiment.spent)}
				label={`of ${dollarsOf(experiment.budget)} for tries`}
				tone={reached ? "err" : undefined}
				title="what the budget holds: the tries your agent sent"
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
