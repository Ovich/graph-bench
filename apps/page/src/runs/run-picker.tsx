// The run picker (see-graph#D27, calls#D22, prototype v17's RunPicker): in the top bar, `run <name> · <time> · <n> calls ▾`,
// opening a menu of the graph's runs, newest first, each with its calls, its end and who started it.
import type { RunSummary } from "@graph-bench/contracts";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { localTimeOf } from "../lib/local-time";

const timeOf = (iso: string) => localTimeOf(iso);
const endOf = (run: RunSummary) =>
	run.threadStatus === "interrupted" ? "interrupted" : run.status;
const callsOf = (run: RunSummary) =>
	`${run.calls} call${run.calls === 1 ? "" : "s"}`;

export function RunPicker(props: {
	/** The CLI's first-run line for the graph; absent, none is drawn (experience-fixes#D7). */
	firstRun?: string;
	/** The graph's runs are not read yet: the skeleton's "…", never "no run yet" for a graph that may have runs (experience-fixes#D13, v2-F11). */
	reading: boolean;
	runs: RunSummary[];
	picked?: string;
	onPick: (run: string) => void;
}) {
	const [open, setOpen] = useState(false);
	// The top bar clips what overflows it: the menu is placed on the page, under its button.
	const [menuAt, setMenuAt] = useState({ top: 0, left: 0 });
	const pickerRef = useRef<HTMLDivElement>(null);
	const buttonRef = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		if (!open) return;
		const closeOutside = (event: MouseEvent) => {
			if (!pickerRef.current?.contains(event.target as Node)) setOpen(false);
		};
		document.addEventListener("mousedown", closeOutside);
		return () => document.removeEventListener("mousedown", closeOutside);
	}, [open]);
	if (props.runs.length === 0 && props.reading)
		return (
			<span className="run-picker none" data-testid="run-picker">
				…
			</span>
		);
	if (props.runs.length === 0)
		return (
			<span className="run-picker none" data-testid="run-picker">
				no run yet
				{props.firstRun && (
					<>
						: <span className="mono">{props.firstRun}</span>
					</>
				)}
			</span>
		);
	const shown =
		props.runs.find((run) => run.name === props.picked) ?? props.runs[0];
	const close = () => {
		setOpen(false);
		buttonRef.current?.focus();
	};
	const pick = (name: string) => {
		props.onPick(name);
		setOpen(false);
		// Focus goes back to the page, so g and f work at once (v4-F10).
		buttonRef.current?.blur();
	};
	return (
		<div className="run-picker" data-testid="run-picker" ref={pickerRef}>
			<button
				type="button"
				ref={buttonRef}
				className="run-button"
				aria-haspopup="menu"
				aria-expanded={open}
				data-testid="run-picker-button"
				onClick={(event) => {
					const below = event.currentTarget.getBoundingClientRect();
					setMenuAt({ top: below.bottom + 4, left: below.left });
					setOpen((isOpen) => !isOpen);
				}}
				onKeyDown={(event) => {
					if (event.key === "Escape" && open) {
						event.stopPropagation();
						close();
					}
				}}
			>
				run <b>{shown?.name}</b>{" "}
				{shown && (
					<span className="f">
						{timeOf(shown.startedAt)} · {callsOf(shown)}
					</span>
				)}{" "}
				<span aria-hidden="true">▾</span>
			</button>
			{open && (
				<div
					className="run-menu"
					role="menu"
					data-testid="run-menu"
					style={menuAt}
					onKeyDown={(event) => moveInMenu(event, close)}
				>
					{props.runs.map((run, index) => (
						<button
							type="button"
							role="menuitem"
							key={run.name}
							className={run.name === shown?.name ? "on" : ""}
							// biome-ignore lint/a11y/noAutofocus: the menu opens on its picked run, as a menu does
							autoFocus={run.name === shown?.name || (!shown && index === 0)}
							onClick={() => pick(run.name)}
						>
							{timeOf(run.startedAt)} <b>{run.name}</b>{" "}
							<span className="f">
								{callsOf(run)} · {endOf(run)}
								{run.byBench ? "" : ` · started by ${run.startedBy}`}
							</span>
						</button>
					))}
				</div>
			)}
		</div>
	);
}

/** Arrows move between the menu's runs, Escape closes it back onto its button. */
function moveInMenu(
	event: React.KeyboardEvent<HTMLDivElement>,
	close: () => void,
) {
	if (event.key === "Escape") {
		event.stopPropagation();
		close();
		return;
	}
	const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
	if (step === undefined) return;
	event.preventDefault();
	event.stopPropagation();
	const items = Array.from(event.currentTarget.querySelectorAll("button"));
	const at = items.indexOf(document.activeElement as HTMLButtonElement);
	items[(at + step + items.length) % items.length]?.focus();
}
