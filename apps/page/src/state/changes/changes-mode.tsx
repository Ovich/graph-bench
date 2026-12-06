// The State tool's Changes mode (graph-bench-large-state#D1–#D3, D11; US2; prototype #1108 "proposed: state modes"
// `apView` + `apSteps`): the run's changed channels ranked as the CLI ranks them, "other" folded behind one line, each
// change shaped by its values, the subgraphs' changes under their node, then the run's steps folded.
// Keys (US5): ↑/↓ move between rows, Enter opens one, Esc closes them all.
import type {
	RankedChange,
	RankedSubgraphChange,
	RunStateView,
	StateViewRun,
} from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import type { OpenedDrawer } from "../state-drawers";
import { badgeOf, OTHER_TIER_WORDS, rankedRowsOf } from "./changes-ranking";
import { ChannelChange } from "./channel-change";
import { RunSteps } from "./run-steps";
import "./changes-mode.css";

const matches = (change: RankedChange, filter: string) =>
	!filter ||
	`${change.channel} ${badgeOf(change.shape)}`
		.toLowerCase()
		.includes(filter.toLowerCase());

/** ↑/↓ between the rows shown, from the one focused (US5). */
function moveFocus(event: KeyboardEvent, mode: HTMLElement) {
	if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
	const rows = [
		...mode.querySelectorAll<HTMLElement>("[data-change-row]"),
	].filter((row) => row.offsetParent !== null);
	const at = rows.indexOf(document.activeElement as HTMLElement);
	const next = rows[event.key === "ArrowDown" ? at + 1 : Math.max(0, at - 1)];
	if (!next) return;
	event.preventDefault();
	next.focus();
}

export function ChangesMode(props: {
	view: RunStateView;
	run: StateViewRun;
	filter: string;
	onOpenDrawer: (drawer: OpenedDrawer) => void;
}) {
	const { view, run, filter } = props;
	const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
	const [otherOpen, setOtherOpen] = useState(false);
	const runLabel = `r${run.turn}`;
	const toggle = (key: string) =>
		setOpened((current) => {
			const next = new Set(current);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});
	const steps = (
		<RunSteps
			run={run}
			runLabel={runLabel}
			onOpenStep={(step) => props.onOpenDrawer({ kind: "step", step })}
		/>
	);
	const mode = useRef<HTMLDivElement>(null);
	const anyOpen = opened.size > 0;
	// US5: the keys work on the mode's rows; Esc closes them before the shell's Esc
	useEffect(() => {
		const element = mode.current;
		if (!element) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape" && anyOpen) {
				event.stopPropagation();
				setOpened(new Set());
				return;
			}
			moveFocus(event, element);
		};
		element.addEventListener("keydown", onKey);
		return () => element.removeEventListener("keydown", onKey);
	}, [anyOpen]);
	// D3: a thread's first run seeds it; nothing to compare
	if (run.seeding)
		return (
			<div className="ch-mode" data-testid="changes-mode" ref={mode}>
				<div className="ch-seed" data-testid="changes-seeding">
					{runLabel} started the thread with {run.seeding.channels} channels{" "}
					<span className="ch-faint">
						· nothing to compare: a later run of the thread shows its changes
					</span>
				</div>
				{steps}
			</div>
		);
	const { shown, other } = rankedRowsOf(run);
	const seeded = view.runs[0]?.seeding;
	const row = (change: RankedChange) => {
		const step = run.steps.findLast((each) =>
			each.changes.some((written) => written.channel === change.channel),
		);
		return (
			<ChannelChange
				key={change.channel}
				change={change}
				values={run.changes.find((each) => each.channel === change.channel)}
				address={`${step?.address ?? run.address}:${change.channel}`}
				turn={run.turn}
				open={opened.has(change.channel)}
				onToggle={() => toggle(change.channel)}
				onOpenChannel={() =>
					props.onOpenDrawer({ kind: "channel", channel: change.channel })
				}
			/>
		);
	};
	const shownRows = shown.filter((change) => matches(change, filter));
	const otherRows = other.filter((change) => matches(change, filter));
	return (
		<div className="ch-mode" data-testid="changes-mode" ref={mode}>
			{seeded && (
				<div className="ch-faint ch-seedline">
					turn 1 · started with {seeded.channels} channels
				</div>
			)}
			<div className="ch-index">
				<b>
					{run.ranked.length} of {view.channels.length || run.ranked.length}{" "}
					channels changed
				</b>{" "}
				<span className="ch-faint">
					output and model-read channels first, then input, then the rest
				</span>
			</div>
			{run.ranked.length === 0 && (
				<div className="ch-faint ch-none">this run changed no channel</div>
			)}
			{filter && shownRows.length + otherRows.length === 0 && (
				<div className="ch-faint ch-none">
					no changed channel matches “{filter}”
				</div>
			)}
			{shownRows.map(row)}
			{otherRows.length > 0 && (
				<details
					className="ch-other"
					open={otherOpen || filter !== ""}
					onToggle={(event) => setOtherOpen(event.currentTarget.open)}
					data-testid="changes-other"
				>
					<summary title={OTHER_TIER_WORDS}>
						+{otherRows.length} other channel
						{otherRows.length === 1 ? "" : "s"} changed{" "}
						<span className="ch-faint">
							{otherRows.map((change) => change.channel).join(", ")}
						</span>
					</summary>
					{otherRows.map(row)}
				</details>
			)}
			<SubgraphChanges changes={run.rankedSubgraphs} filter={filter} />
			{steps}
		</div>
	);
}

/** Each subgraph's ranked changes under its node, and what the parent took up (D1). */
function SubgraphChanges(props: {
	changes: RankedSubgraphChange[];
	filter: string;
}) {
	const shown = props.changes.filter((change) => matches(change, props.filter));
	if (!shown.length) return null;
	const subgraphs = [...new Set(shown.map((change) => change.subgraph))];
	return (
		<div className="ch-subs" data-testid="changes-subgraphs">
			{subgraphs.map((subgraph) => (
				<div key={subgraph} className="ch-sub">
					<div className="ch-subh">
						<code>{subgraph}</code> <span className="ch-faint">subgraph</span>
					</div>
					{shown
						.filter((change) => change.subgraph === subgraph)
						.map((change) => (
							<div
								className="ch-subrow"
								key={change.channel}
								data-change-row=""
								tabIndex={-1}
							>
								<code className="ch-name">{change.channel}</code>
								<span className="ch-badge">{badgeOf(change.shape)}</span>
								<span className="ch-writer">
									{change.writers.map((writer) => writer.node).join(", ")}
								</span>
								<span className="ch-faint">
									→ parent:{" "}
									{change.parent ? change.parent.summary : "unchanged"}
								</span>
								<span className="ch-space" />
								<span className={`ch-tier ${change.tier}`}>{change.tier}</span>
							</div>
						))}
				</div>
			))}
		</div>
	);
}
