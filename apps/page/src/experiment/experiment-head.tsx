// The experiment's head (experiments#D7, #D24, #D25; v17 `ExperimentHead`): Pause / Continue at its left, the question
// with its picker, the question's spend of its budget and the state at its right.
import type {
	ExperimentDetail,
	ExperimentSummary,
} from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { useDismiss } from "../lib/dismiss";
import { momentWordsOf } from "../lib/local-time";
import { Waits } from "../lib/pulse";
import { ExperimentMandate } from "./experiment-mandate";
import { type PauseMove, postPauseMove } from "./experiment-pause";
import {
	humanNeededFor,
	shownStateOf,
	stateLookOf,
	stateWordsOf,
} from "./experiment-words";

/** What tells two experiments apart in the picker: its time, how many were kept, its state (experience-fixes#D16, v2-X7). */
function pickerDetailsOf(experiment: ExperimentSummary): string {
	return [
		momentWordsOf(experiment.opened),
		`${experiment.keptCount} kept`,
		stateWordsOf(experiment.state),
	].join(" · ");
}

/** What the picker opens: an experiment, or a lab outside any (experiments#D35 (6)). */
export type ExperimentsPick = { experiment: string } | { lab: string };

export function ExperimentPicker(props: {
	title: string;
	/** `exp:3`, beside the question. */
	id?: string;
	experiments: ExperimentSummary[];
	labsOutside: string[];
	picked: ExperimentsPick;
	onPick: (pick: ExperimentsPick) => void;
	/** Changed, it opens: several wait for the human. */
	opens?: number;
}) {
	const [open, setOpen] = useState(false);
	useEffect(() => {
		if (props.opens) setOpen(true);
	}, [props.opens]);
	const root = useRef<HTMLSpanElement>(null);
	useDismiss(open, root, () => setOpen(false));
	const pick = (chosen: ExperimentsPick) => {
		setOpen(false);
		props.onPick(chosen);
	};
	const isPicked = (chosen: ExperimentsPick) =>
		JSON.stringify(chosen) === JSON.stringify(props.picked);
	return (
		<span className="labpick xpick" ref={root}>
			<button
				type="button"
				className="xq"
				aria-haspopup="true"
				aria-expanded={open}
				title={`the project's experiments: ${props.experiments.length}`}
				data-testid="experiment-picker"
				data-component="experiment-picker"
				onClick={() => setOpen((was) => !was)}
			>
				{props.title}
				{props.id && <small className="xid"> {props.id}</small>}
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
							{each.question}
							<span className="xoptstate">
								{each.id} · {pickerDetailsOf(each)}
								{each.state !== "ended" && each.waitsForHuman && (
									<b>
										{" "}
										· <Waits />
										{each.waitsForHuman === "yes"
											? ""
											: ` human needed: ${humanNeededFor(each)}`}
									</b>
								)}
							</span>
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

export function ExperimentHead(props: {
	experiment: ExperimentDetail;
	experiments: ExperimentSummary[];
	labsOutside: string[];
	onPick: (pick: ExperimentsPick) => void;
	/** When its last try was sent: a state never stands alone. */
	lastAt?: string;
	/** The read after the one shown failed, in words: said on the time. */
	unread?: string;
	/** The picker opens. */
	choose?: number;
	/** To what waits for the human: the card, the proposed rubric or the judging; none, it is said in the chat. */
	onHuman?: () => void;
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
	const told = shownStateOf(experiment);
	const state = paused && told !== "ended" ? "paused" : told;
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
		<header
			className="hd xhd"
			data-testid="experiment-head"
			data-component="experiment-head"
		>
			<ExperimentPicker
				title={experiment.question}
				id={experiment.id}
				experiments={props.experiments}
				labsOutside={props.labsOutside}
				picked={{ experiment: experiment.id }}
				onPick={props.onPick}
				opens={props.choose}
			/>
			<span className="grow" />
			{refusal && (
				<span className="labfailed" role="status" data-testid="pause-failed">
					the bench refused it: {refusal}
				</span>
			)}
			{experiment.state !== "ended" &&
				(experiment.waitsForHuman || props.onHuman) && <Waits />}
			<button
				type="button"
				className={`pill x-${stateLookOf(shownState)}`}
				data-testid="experiment-state"
				data-component="experiment-state"
				data-state={shownState}
				title={humanNeededFor(experiment)}
				disabled={!props.onHuman}
				onClick={props.onHuman}
			>
				{stateWordsOf(shownState)}
			</button>
			{(experiment.ended ?? props.lastAt) && (
				<span className="xlast" title={props.unread}>
					{experiment.ended
						? `at ${momentWordsOf(experiment.ended)}`
						: `last sent ${momentWordsOf(props.lastAt as string)}`}
				</span>
			)}
			<ExperimentMandate experiment={experiment} />
			{experiment.state !== "ended" && (
				<PauseToggle paused={paused} onPressed={onPressed} />
			)}
		</header>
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
