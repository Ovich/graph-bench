// The experiment's head (experiments#D7, #D24, #D25; v17 `ExperimentHead`): Pause / Continue at its left, the question
// with its picker, "differs by N tokens", the question's spend of its budget and the state at its right.
import {
	type ExperimentDetail,
	type ExperimentSummary,
	type MatchVerdict,
	matchWordsOf,
	type RunSpend,
} from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { countOf, dollarsOf } from "../lib/amount-words";
import { localTimeOf } from "../lib/local-time";
import { type PauseMove, postPauseMove } from "./experiment-pause";
import { differsWordsOf, stateLookOf, stateWordsOf } from "./experiment-words";

/** What tells two experiments apart in the picker: its time, rounds and kept, its state (experience-fixes#D16, v2-X7). */
function pickerDetailsOf(experiment: ExperimentSummary): string {
	return [
		localTimeOf(experiment.opened, "minutes"),
		countOf(experiment.roundCount, "round"),
		`${experiment.keptCount} kept`,
		stateWordsOf(experiment.state),
	].join(" · ");
}

/** What the picker opens: an experiment, or a lab outside any (experiments#D35 (6)). */
export type ExperimentsPick = { experiment: string } | { lab: string };

export function ExperimentPicker(props: {
	title: string;
	experiments: ExperimentSummary[];
	labsOutside: string[];
	picked: ExperimentsPick;
	onPick: (pick: ExperimentsPick) => void;
}) {
	const [open, setOpen] = useState(false);
	const pick = (chosen: ExperimentsPick) => {
		setOpen(false);
		props.onPick(chosen);
	};
	const isPicked = (chosen: ExperimentsPick) =>
		JSON.stringify(chosen) === JSON.stringify(props.picked);
	return (
		<span className="labpick xpick">
			<button
				type="button"
				className="xq"
				aria-haspopup="true"
				aria-expanded={open}
				title={`the project's experiments: ${props.experiments.length}`}
				data-testid="experiment-picker"
				data-component="experiment-picker"
				onClick={() => setOpen((was) => !was)}
				onKeyDown={(event) => {
					if (event.key === "Escape") setOpen(false);
				}}
			>
				{props.title}
				<span className="xpk">▾</span>
			</button>
			{open && (
				<div className="labmenu" data-testid="experiment-menu">
					{props.experiments.map((each) => (
						<button
							type="button"
							key={each.id}
							className={
								isPicked({ experiment: each.id }) ? "labopt on" : "labopt"
							}
							onClick={() => pick({ experiment: each.id })}
						>
							<span className="xoptid">{each.id}</span> {each.question}
							<span className="xoptstate"> · {pickerDetailsOf(each)}</span>
						</button>
					))}
					{props.labsOutside.length > 0 && (
						<div className="xmenuh">labs outside any experiment</div>
					)}
					{props.labsOutside.map((lab) => (
						<button
							type="button"
							key={lab}
							className={isPicked({ lab }) ? "labopt on" : "labopt"}
							onClick={() => pick({ lab })}
						>
							{lab}
						</button>
					))}
				</div>
			)}
		</span>
	);
}

/** v17 `PauseToggle`: drawn only while the experiment is open (D25); pressed, it shows its new state at once. */
function PauseToggle(props: {
	paused: boolean;
	onPressed: (move: PauseMove) => void;
}) {
	const move: PauseMove = props.paused ? "continue" : "pause";
	return (
		<button
			type="button"
			className={props.paused ? "pausebtn on" : "pausebtn"}
			aria-pressed={props.paused}
			title={
				props.paused
					? "Continue: the agent may send again"
					: "Pause: the agent's next send is refused (exit 7) until you continue"
			}
			data-testid="pause-toggle"
			data-component="pause-toggle"
			onClick={() => props.onPressed(move)}
		>
			{props.paused ? <PlayIcon /> : <PauseIcon />}
			<span className="pl">{props.paused ? "Continue" : "Pause"}</span>
		</button>
	);
}

/** exp-spend: labs, runs and their total; the bar and `over` hold the lab spend alone (what the budget enforces). */
export function BudgetLine(props: {
	spent: number;
	budget: number;
	runSpend?: RunSpend;
}) {
	const runs = props.runSpend ?? { spent: 0, runs: 0, unpriced: 0 };
	const reached = props.spent >= props.budget;
	const share = props.budget > 0 ? Math.min(1, props.spent / props.budget) : 1;
	const counted = `${runs.runs} ${runs.runs === 1 ? "run" : "runs"}${runs.unpriced ? `, ${runs.unpriced} unpriced` : ""}`;
	return (
		<span
			className={reached ? "bud over" : "bud"}
			title="the bar and the budget hold the lab sends; runs are reported, not enforced"
			data-testid="experiment-budget"
			data-component="experiment-budget"
		>
			{`labs ${dollarsOf(props.spent)} · runs ${dollarsOf(runs.spent)} (${counted}) · total ${dollarsOf(props.spent + runs.spent)} of ${dollarsOf(props.budget)}`}
			<i>
				<b style={{ width: `${Math.round(share * 100)}%` }} />
			</i>
		</span>
	);
}

export function ExperimentHead(props: {
	experiment: ExperimentDetail;
	experiments: ExperimentSummary[];
	labsOutside: string[];
	/** The latest round's lab's match, for "differs by N tokens" (D7). */
	match?: MatchVerdict;
	onPick: (pick: ExperimentsPick) => void;
}) {
	const { experiment } = props;
	// Pressed, the toggle and the state show the move at once (D25); once the records report it, they alone are shown,
	// so a later change from elsewhere (`gbench experiment --continue`) shows as it comes.
	const [pendingPaused, setPendingPaused] = useState<boolean | undefined>();
	const [refusal, setRefusal] = useState<string | undefined>();
	const recordedPaused = experiment.pause.paused;
	useEffect(() => {
		if (pendingPaused === recordedPaused) setPendingPaused(undefined);
	}, [pendingPaused, recordedPaused]);
	const paused = pendingPaused ?? recordedPaused;
	const state =
		paused && experiment.state !== "ended" ? "paused" : experiment.state;
	const shownState = !paused && state === "paused" ? "running" : state;
	const onPressed = (move: PauseMove) => {
		setPendingPaused(move === "pause");
		setRefusal(undefined);
		postPauseMove(move).then((answer) => {
			if (!("problem" in answer)) return;
			setPendingPaused(undefined);
			setRefusal(answer.problem);
		});
	};
	return (
		<div
			className="xhead"
			data-testid="experiment-head"
			data-component="experiment-head"
		>
			<div className="xh1">
				{experiment.state !== "ended" && (
					<PauseToggle paused={paused} onPressed={onPressed} />
				)}
				<ExperimentPicker
					title={experiment.question}
					experiments={props.experiments}
					labsOutside={props.labsOutside}
					picked={{ experiment: experiment.id }}
					onPick={props.onPick}
				/>
				{props.match?.verdict === "differs" && (
					<span
						className="labmatch differs"
						title={matchWordsOf(props.match)}
						data-testid="experiment-match"
					>
						{differsWordsOf(props.match.byTokens)}
					</span>
				)}
				<span className="grow" />
				<BudgetLine
					spent={experiment.spent}
					budget={experiment.budget}
					runSpend={experiment.runSpend}
				/>
				<span
					className={`xstate ${stateLookOf(shownState)}`}
					data-testid="experiment-state"
					data-component="experiment-state"
					data-state={shownState}
				>
					{stateWordsOf(shownState)}
				</span>
			</div>
			{refusal && (
				<div className="labfailed" role="status" data-testid="pause-failed">
					the bench refused it: {refusal}
				</div>
			)}
		</div>
	);
}

function PauseIcon() {
	return (
		<svg className="pz" viewBox="0 0 14 14" aria-hidden="true">
			<rect x="3" y="2.5" width="2.6" height="9" rx="0.8" fill="currentColor" />
			<rect
				x="8.4"
				y="2.5"
				width="2.6"
				height="9"
				rx="0.8"
				fill="currentColor"
			/>
		</svg>
	);
}

function PlayIcon() {
	return (
		<svg className="pz" viewBox="0 0 14 14" aria-hidden="true">
			<path d="M4 2.5v9l7.5-4.5z" fill="currentColor" />
		</svg>
	);
}
