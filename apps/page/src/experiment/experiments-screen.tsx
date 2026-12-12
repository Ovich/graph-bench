// The Experiments screen (experiments#D7, #D24, #D25; ideas-and-judge#1265): an experiment's head and mandate, its
// Overview or one idea of it over the lab's own round panel; a lab outside any experiment as sprint 5 drew it; "No experiment yet".
// Read-only but for Pause / Continue (PD12, PD94).
import {
	type ExperimentDetail,
	type ExperimentList,
	type ExperimentRound,
	type ExperimentSummary,
	type IdeaCase,
	ideasOf,
} from "@graph-bench/contracts";
import { LabsScreen } from "../lab";
import { countOf, dollarsOf } from "../lib/amount-words";
import { DevTool } from "../lib/dev-tool";
import { useReadJson } from "../lib/use-read-json";
import {
	ExperimentHead,
	ExperimentPicker,
	type ExperimentsPick,
} from "./experiment-head";
import { ExperimentMandate } from "./experiment-mandate";
import { ExperimentNav } from "./experiment-nav";
import { ExperimentOverview } from "./experiment-overview";
import { OpenedIdea } from "./opened-idea";
import "./experiments-screen.css";

/** A round of the screen: its variant and its number in it. */
export type ExperimentRoundRef = Pick<ExperimentRound, "variant" | "round">;

export interface ExperimentsScreenProps {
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
			<LabsScreen
				labName={labName}
				liveSeq={props.liveSeq}
				round={props.round}
				onRound={props.onRound}
				onPickLab={(lab) => props.onPick({ lab })}
				onOpenCall={props.onOpenCall}
				openExperiment={list.experiments.find((each) => each.state !== "ended")}
				picker={
					<ExperimentPicker
						title={labName}
						experiments={list.experiments}
						labsOutside={list.labsOutside}
						picked={{ lab: labName }}
						onPick={props.onPick}
					/>
				}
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

function ExperimentView(
	props: ExperimentsScreenProps & {
		experimentId: string;
		experiments: ExperimentSummary[];
		labsOutside: string[];
	},
) {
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
				the experiment {props.experimentId} could not be read ({reading.problem}
				); trying again
			</div>
		);
	const experiment = reading.value;
	const ideas = ideasOf(experiment);
	const cases = ideas.flatMap((idea) => idea.cases);
	const opened = cases.find((each) => each.variant === props.round?.variant);
	const idea = opened && ideas.find((each) => each.cases.includes(opened));
	const open = (picked: IdeaCase | undefined) =>
		props.onRound(
			picked && {
				variant: picked.variant,
				round: picked.rounds[0]?.round ?? 1,
			},
		);
	const tries = cases
		.flatMap((each) => each.rounds)
		.reduce((sum, round) => sum + round.tryCount, 0);
	return (
		<DevTool
			name="experiments"
			className="xtool"
			header={{
				title: "Experiments",
			}}
			context={`${experiment.id}${opened ? ` · v:${opened.variant}` : ""} · ${countOf(cases.length, "variant")} · ${countOf(tries, "try", "tries")} · labs ${dollarsOf(experiment.spent)} of ${dollarsOf(experiment.budget)}`}
			placeholder="filter replies"
		>
			{(filter) => (
				<div
					className="labs xpv"
					data-testid="experiments-screen"
					data-component="experiments-tool"
				>
					<div className="xheadwrap">
						<ExperimentHead
							experiment={experiment}
							experiments={props.experiments}
							labsOutside={props.labsOutside}
							onPick={props.onPick}
						/>
						<ExperimentMandate experiment={experiment} />
					</div>
					<div className="xcols">
						<ExperimentNav
							ideas={ideas}
							opened={idea}
							onOverview={() => open(undefined)}
							onOpen={(picked) => open(picked.cases[0])}
						/>
						{idea && opened ? (
							<OpenedIdea
								key={opened.variant}
								experiment={experiment}
								idea={idea}
								opened={opened}
								liveSeq={props.liveSeq}
								onCase={open}
								onOpenCall={props.onOpenCall}
								find={filter}
							/>
						) : ideas.length > 0 ? (
							<ExperimentOverview
								experiment={experiment}
								ideas={ideas}
								onOpen={(picked) => open(picked.cases[0])}
							/>
						) : (
							<div className="empty" data-testid="experiment-no-round">
								Nothing sent yet.{" "}
								{experiment.state === "proposed"
									? "You agree the mandate first; the baseline's free tries and asks may go before."
									: "Your agent sends a lab under it."}
							</div>
						)}
					</div>
				</div>
			)}
		</DevTool>
	);
}
