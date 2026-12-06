// The State tool's Changes mode (graph-bench-large-state#D1–#D3, D11; US2; prototype #1108 "proposed: state modes"
// `apView` + `apSteps`): the run's changed channels ranked as the CLI ranks them, "other" folded behind one line, each
// change shaped by its values, the subgraphs' changes under their node, then the run's steps folded.
// Keys (US5) are the shell's: every row `data-row`, its address and value for c and y.
import type {
	RankedChange,
	RankedSubgraphChange,
	RunStateView,
	StateViewRun,
} from "@graph-bench/contracts";
import { useState } from "react";
import type { OpenedDrawer } from "../state-drawers";
import { badgeOf, OTHER_TIER_WORDS, rankedRowsOf } from "./changes-ranking";
import { ChannelChange } from "./channel-change";
import { RunSteps } from "./run-steps";
import "./changes-mode.css";

const matches = (
	change: Pick<RankedChange, "channel" | "shape">,
	filter: string,
) =>
	!filter ||
	`${change.channel} ${badgeOf(change.shape)}`
		.toLowerCase()
		.includes(filter.toLowerCase());

export function ChangesMode(props: {
	view: RunStateView;
	run: StateViewRun;
	filter: string;
	onOpenDrawer: (drawer: OpenedDrawer) => void;
	/** opens Thread mode on a channel's log */
	onOpenLog: (channel: string) => void;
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
	// D3: a thread's first run seeds it; nothing to compare
	if (run.seeding)
		return (
			<div
				className="ch-mode"
				data-testid="changes-mode"
				data-component="state-changes"
			>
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
				onOpenLog={() => props.onOpenLog(change.channel)}
				writerStep={step}
				onOpenStep={(opened) =>
					props.onOpenDrawer({ kind: "step", step: opened })
				}
			/>
		);
	};
	const shownRows = shown.filter((change) => matches(change, filter));
	const otherRows = other.filter((change) => matches(change, filter));
	return (
		<div
			className="ch-mode ch-ranked"
			data-testid="changes-mode"
			data-component="state-changes"
		>
			<ChannelMiniIndex
				run={run}
				total={view.channels.length}
				rows={[...shownRows, ...otherRows]}
			/>
			<div className="ch-main" data-component="channel-index">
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
		</div>
	);
}

/** The sticky list of the changed channels, beside the ranked rows from 1600 px (one-design#D1). */
function ChannelMiniIndex(props: {
	run: StateViewRun;
	total: number;
	rows: RankedChange[];
}) {
	return (
		<nav
			className="ch-mini"
			data-component="channel-mini-index"
			aria-label="changed channels"
		>
			<div className="ch-minih">
				{props.run.ranked.length} of {props.total || props.run.ranked.length}{" "}
				changed
			</div>
			{props.rows.map((change) => (
				<a key={change.channel} href={`#ch-${change.channel}`}>
					{change.channel}
				</a>
			))}
		</nav>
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
								data-row=""
								data-address={`${subgraph}:${change.channel}`}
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
