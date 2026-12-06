// The Experiments screen (experiments#D7, #D24, #D25; v17 `ExperimentsTool`): an experiment's head, mandate, rounds by call and
// a round's decision over the lab's own round panel; a lab outside any experiment as sprint 5 drew it; "No experiment yet".
// Read-only but for Pause / Continue (PD12, PD94).
import type {
	ExperimentDetail,
	ExperimentList,
	ExperimentRound,
	ExperimentSummary,
} from "@graph-bench/contracts";
import { LabsScreen, RoundPanel, useLabDetail } from "../lab";
import { dollarsOf } from "../lib/amount-words";
import { DevTool } from "../lib/dev-tool";
import { useReadJson } from "../lib/use-read-json";
import {
	ExperimentHead,
	ExperimentPicker,
	type ExperimentsPick,
} from "./experiment-head";
import { ExperimentMandate } from "./experiment-mandate";
import { ExperimentRounds, experimentRoundKeyOf } from "./experiment-rounds";
import { RoundDecision } from "./round-decision";
import "./experiments-screen.css";

/** A round of the screen: its variant and its number in it. */
export type ExperimentRoundRef = Pick<ExperimentRound, "variant" | "round">;

export interface ExperimentsScreenProps {
	/** `exp:<n>` picked; none: the open experiment first, else the newest. */
	experimentId?: string;
	/** A lab outside any experiment picked. */
	labName?: string;
	liveSeq: number;
	/** Following opens the newest round (PD §3.7). */
	following: boolean;
	round?: ExperimentRoundRef;
	onRound: (round: ExperimentRoundRef) => void;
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
				following={props.following}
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
			The agent opens one with its mandate:{" "}
			<span className="m mono">
				gbench experiment "&lt;question&gt;" --mandate &lt;file&gt;
			</span>
		</div>
	);
}

const roundsOf = (experiment: ExperimentDetail) =>
	experiment.calls.flatMap((group) => group.rounds);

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
	const rounds = roundsOf(experiment);
	const newest = [...rounds].sort((a, b) => (a.at < b.at ? -1 : 1)).at(-1);
	const opened =
		(!props.following &&
			props.round &&
			rounds.find(
				(round) =>
					experimentRoundKeyOf(round) ===
					experimentRoundKeyOf(props.round as ExperimentRoundRef),
			)) ||
		newest;
	const latestGroup = experiment.calls.find(
		(group) => group.lab === newest?.lab,
	);
	const variants = new Set(rounds.map((round) => round.variant));
	const tries = rounds.reduce((sum, round) => sum + round.tryCount, 0);
	return (
		<DevTool
			name="experiments"
			header={{
				title: "Experiments",
				sub: "question · mandate · rounds · verdicts",
				cli: `gbench show exp:${experiment.id}`,
			}}
			context={`exp:${experiment.id}${opened ? ` · v:${opened.variant}` : ""} · ${variants.size} variants · ${tries} tries · ${dollarsOf(experiment.spent)} of ${dollarsOf(experiment.budget)}`}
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
							match={latestGroup?.match}
							onPick={props.onPick}
						/>
						<ExperimentMandate experiment={experiment} />
					</div>
					<div className="labcols">
						<ExperimentRounds
							calls={experiment.calls}
							opened={opened}
							onOpen={(round) =>
								props.onRound({ variant: round.variant, round: round.round })
							}
							onOpenCall={props.onOpenCall}
						/>
						{opened ? (
							<ExperimentRoundPane
								experiment={experiment}
								round={opened}
								liveSeq={props.liveSeq}
								onOpenCall={props.onOpenCall}
								find={filter}
							/>
						) : (
							<div className="empty" data-testid="experiment-no-round">
								No round yet.{" "}
								{experiment.state === "proposed" ? (
									"The person agrees the mandate first; the baseline's free tries and asks may go before."
								) : (
									<>
										The agent sends a lab under it:{" "}
										<span className="m mono xnowrap">
											gbench resend &lt;lab&gt;
										</span>
									</>
								)}
							</div>
						)}
					</div>
				</div>
			)}
		</DevTool>
	);
}

/** The round's decision over the lab's own round panel (the page `lab/`' entry, §3). */
function ExperimentRoundPane(props: {
	experiment: ExperimentDetail;
	round: ExperimentRound;
	liveSeq: number;
	onOpenCall: (address: string) => void;
	find: string;
}) {
	const reading = useLabDetail(props.round.lab, props.liveSeq);
	const lab = reading && "value" in reading ? reading.value : undefined;
	const labRound = lab?.rounds.find(
		(each) =>
			each.variant === props.round.variant && each.round === props.round.round,
	);
	return lab && labRound ? (
		<RoundPanel
			lab={lab}
			round={labRound}
			liveSeq={props.liveSeq}
			onOpenCall={props.onOpenCall}
			find={props.find}
			decision={
				<RoundDecision experiment={props.experiment} round={props.round} />
			}
		/>
	) : (
		<div className="f labs-reading">reading the round…</div>
	);
}
