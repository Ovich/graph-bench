// The line before a run's rows, at the list's top while they are in view: when, which run, how it went, what it took.
// Pressed, the run opens in the pane; its thread, pressed, keeps that thread's runs.
import { idSaidOf, type RangeRun } from "@graph-bench/contracts";
import { type ReactNode, useEffect, useState } from "react";
import { countOf } from "../lib/amount-words";
import { localTimeOf, wholeMomentOf } from "../lib/local-time";
import { Live } from "../lib/pulse";
import { isStarterKnown, startedWordOf } from "./run-origin";
import { costWordsOf, isGoing, runTimeWords, standingOf } from "./run-words";

/** A thread as a line has room for it: its id's beginning, as long as tells it from the others. */
export function threadWordOf(
	threadId: string,
	among: readonly string[] = [],
): string {
	const said = idSaidOf(threadId, among);
	return threadId.length <= said.length + 1 ? threadId : `${said}…`;
}

/** Why a view has nothing of a run, or what of it is not all recorded; pressed, what there is of it opens under it. */
export interface SaidOfRun {
	words: string;
	title?: string;
	isOpen?: boolean;
	onPress?: () => void;
}

export function RunDivider(props: {
	run: RangeRun;
	/** The day, where a time alone would not say when. */
	day?: string;
	/** What the address names is this run, or in it. */
	isLit: boolean;
	isOpen: boolean;
	/** A run is what is opened: the keys then go from run to run. */
	isStep: boolean;
	/** Why the view has nothing of it, or what of it is not all recorded. */
	says?: SaidOfRun;
	thread?: string;
	threadWord: (threadId: string) => string;
	onOpen: () => void;
	onThread: (threadId: string | undefined) => void;
}) {
	const { run, says } = props;
	const { words, tone } = standingOf(run.status);
	const cost = costWordsOf(run);
	// none kept, or none yet: a figure would say it made none
	const isSilent =
		run.calls === 0 &&
		(says !== undefined || isGoing(run) || run.callsFrom !== "stream");
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the run's own button is in it, for the keys
		// biome-ignore lint/a11y/useKeyWithClickEvents: the run's own button is in it, for the keys
		<div
			className={["run-div", props.isLit && "lit", props.isOpen && "open"]
				.filter(Boolean)
				.join(" ")}
			data-component="run-divider"
			data-testid="run-divider"
			data-run={run.address}
			data-open-key={runKeyOf(run.address)}
			{...(props.isStep && {
				"data-row": "",
				"data-address": `gbench://${run.address}`,
				"aria-expanded": props.isOpen,
				tabIndex: -1,
			})}
			onClick={(event) => {
				if (!(event.target as HTMLElement).closest("button")) props.onOpen();
			}}
		>
			<time dateTime={run.startedAt} title={wholeMomentOf(run.startedAt)}>
				{props.day && <b>{props.day}</b>} {localTimeOf(run.startedAt)}
			</time>
			<button
				type="button"
				className="run-div-name"
				title={`${run.address}: its input, its output, how it went`}
				onClick={props.onOpen}
			>
				{run.address}
			</button>
			{run.threadId ? (
				<button
					type="button"
					className="run-div-thread"
					title={
						props.thread
							? "every thread again"
							: `thread ${run.threadId}: press for its runs only`
					}
					data-testid="run-thread"
					onClick={() =>
						props.onThread(props.thread ? undefined : run.threadId)
					}
				>
					thread {props.threadWord(run.threadId)}
				</button>
			) : (
				<span className="run-div-thread" />
			)}
			<span className="run-div-by">
				{isStarterKnown(run) && startedWordOf(run)}
			</span>
			<span className="run-div-says">
				<span className={tone && `stands-${tone}`} data-testid="run-standing">
					{tone === "live" && <Live />} {words}
				</span>
				{run.error && (
					<span className="stands-err" title={run.error}>
						{run.error}
					</span>
				)}
				{says &&
					(says.onPress ? (
						<button
							type="button"
							className="run-says"
							title={says.title ?? says.words}
							aria-expanded={says.isOpen}
							data-testid="run-says"
							onClick={says.onPress}
						>
							<i aria-hidden="true">{says.isOpen ? "▾" : "▸"}</i> {says.words}
						</button>
					) : (
						<span
							className="run-says"
							title={says.title ?? says.words}
							data-testid="run-says"
						>
							{says.words}
						</span>
					))}
			</span>
			<span className="r run-div-took">
				{tone === "live" ? <TimeSoFar run={run} /> : runTimeWords(run, 0)}
			</span>
			<span className="r run-div-calls">
				{isSilent ? "" : countOf(run.calls, "call")}
			</span>
			<span className="r run-div-cost" title={cost.title}>
				{isSilent ? "" : cost.shown}
			</span>
		</div>
	);
}

/** Its row's key among what can be opened, apart from any call's address. */
export const runKeyOf = (address: string): string => `run:${address}`;

/** Drawn again each second, and only it. */
function TimeSoFar(props: { run: RangeRun }): ReactNode {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1_000);
		return () => clearInterval(timer);
	}, []);
	return runTimeWords(props.run, now);
}
