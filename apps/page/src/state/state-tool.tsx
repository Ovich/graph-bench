// The State tool (graph-bench-large-state#D11, #D18, prototype #1108 story "proposed: state modes"): one header bar
// (snapshot · changes · thread, the address, the `/` filter, the keys) over the mode's rows; every value from
// `/api/state` (`State.view`, `State.snapshot`, `State.channelLog`).
import type { RunStateView } from "@graph-bench/contracts";
import { useRef, useState } from "react";
import { copyText } from "../lib/json-viewer";
import { useReadJson } from "../lib/use-read-json";
import { ChangesMode } from "./changes";
import { type OpenedDrawer, StateDrawer } from "./state-drawers";
import { defaultModeOf, modesOf, type StateMode } from "./state-modes";
import { SnapshotMode } from "./state-snapshot";
import { ThreadMode } from "./state-thread";
import "./state-tool.css";

export const statePathOf = (graphId: string, runName: string) =>
	`/api/state/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}`;

/** Dollars as the page says them (D16): under $0.0001 as `< $0.0001`. */
export const usd = (amount: number | null) =>
	amount === null
		? "—"
		: amount > 0 && amount < 0.0001
			? "< $0.0001"
			: `$${amount.toFixed(amount < 0.01 ? 4 : 2)}`;
export const seconds = (ms: number | null) =>
	ms === null ? "—" : `${(ms / 1000).toFixed(1)} s`;
export const clock = (at: string) => new Date(at).toLocaleTimeString();

export function StateTool(props: {
	graphId: string;
	runName: string;
	liveSeq: number;
}) {
	const reading = useReadJson<RunStateView>(
		statePathOf(props.graphId, props.runName),
		props.liveSeq,
	);
	if (!reading)
		return (
			<div className="empty" data-testid="state-reading">
				reading the run's state…
			</div>
		);
	if ("problem" in reading)
		return (
			<div className="empty" data-testid="state-read-failed">
				the run's state could not be read ({reading.problem})
			</div>
		);
	if (!reading.value.hasState)
		return (
			<div className="empty" data-testid="state-none">
				no checkpoint state recorded for this run (recorded before gbench kept
				it, or the server sent none)
			</div>
		);
	return (
		<StateModes
			key={`${props.graphId}/${props.runName}`}
			view={reading.value}
			liveSeq={props.liveSeq}
		/>
	);
}

/** The rows the keys move over: every `[data-row]` shown. */
const rowsIn = (root: HTMLElement) =>
	[...root.querySelectorAll<HTMLElement>("[data-row]")].filter(
		(row) => row.offsetParent !== null,
	);

function StateModes(props: { view: RunStateView; liveSeq: number }) {
	const { view } = props;
	const [mode, setMode] = useState<StateMode>(defaultModeOf(view.runs.length));
	const [shownRun, setShownRun] = useState(view.run);
	const [filter, setFilter] = useState("");
	const [opened, setOpened] = useState<OpenedDrawer | null>(null);
	const root = useRef<HTMLDivElement>(null);
	const filterField = useRef<HTMLInputElement>(null);
	const run =
		view.runs.find((each) => each.run === shownRun) ?? view.runs.at(-1);
	if (!run) return null;
	const openRun = (name: string) => {
		setShownRun(name);
		setMode("changes");
	};
	const context =
		mode === "thread"
			? `${view.address} · ${view.runs.length} runs`
			: `${run.address} · run ${run.turn}/${view.runs.length} · ${run.calls} calls · ${usd(run.costUsd)}${run.readShare === null ? "" : ` · ${Math.round(run.readShare * 100)}% cache read`}`;
	const onKeyDown = (event: React.KeyboardEvent) => {
		if (event.ctrlKey || event.metaKey || event.altKey || !root.current) return;
		const target = event.target as HTMLElement;
		const inField = target.matches("input, select, textarea");
		if (event.key === "Escape") {
			if (opened) setOpened(null);
			else if (inField && target === filterField.current) {
				setFilter("");
				target.blur();
			} else {
				const row = target.closest<HTMLElement>("[data-row]");
				if (row?.getAttribute("aria-expanded") === "true") row.click();
			}
			return;
		}
		if (event.key === "/" && !inField) {
			event.preventDefault();
			filterField.current?.focus();
			return;
		}
		if (inField) {
			if (event.key === "ArrowDown" && target === filterField.current) {
				event.preventDefault();
				rowsIn(root.current)[0]?.focus();
			}
			return;
		}
		const rows = rowsIn(root.current);
		const at = rows.indexOf(document.activeElement as HTMLElement);
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			const next =
				rows[
					Math.max(
						0,
						Math.min(
							rows.length - 1,
							at < 0 ? 0 : at + (event.key === "ArrowDown" ? 1 : -1),
						),
					)
				];
			next?.focus();
			next?.scrollIntoView({ block: "nearest" });
			return;
		}
		const row = rows[at];
		if (!row) return;
		if (event.key === "Enter" && row.tagName !== "BUTTON") {
			event.preventDefault();
			row.click();
		}
		if (event.key === "c" && row.dataset.address) copyText(row.dataset.address);
		if (event.key === "y" && row.dataset.value !== undefined)
			copyText(row.dataset.value);
	};
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the tool's keys act on the focused row (US5)
		<div
			className={opened ? "state-tool split" : "state-tool"}
			data-testid="state-tool"
			ref={root}
			onKeyDown={onKeyDown}
		>
			<div className="st-head" data-testid="state-head">
				<span className="st-seg" role="tablist">
					{modesOf(view.runs.length).map((each) => (
						<button
							key={each}
							type="button"
							role="tab"
							aria-selected={mode === each}
							className={mode === each ? "on" : ""}
							onClick={() => setMode(each)}
						>
							{each}
						</button>
					))}
				</span>
				<code className="st-ctx" title={context}>
					{context}
				</code>
				<input
					ref={filterField}
					className="st-q"
					type="search"
					placeholder="/ filter path or value"
					aria-label="filter path or value"
					value={filter}
					onChange={(event) => setFilter(event.currentTarget.value)}
				/>
				<span className="st-keys">
					<kbd>↑</kbd>
					<kbd>↓</kbd> move <kbd>↵</kbd> open <kbd>esc</kbd> close <kbd>/</kbd>{" "}
					filter <kbd>c</kbd> path <kbd>y</kbd> value
				</span>
			</div>
			{mode === "changes" && (
				<ChangesMode
					view={view}
					run={run}
					filter={filter}
					onOpenDrawer={setOpened}
				/>
			)}
			{mode === "snapshot" && (
				<SnapshotMode
					view={view}
					run={run}
					filter={filter}
					liveSeq={props.liveSeq}
					onOpenDrawer={setOpened}
				/>
			)}
			{mode === "thread" && (
				<ThreadMode
					view={view}
					shownRun={run.run}
					filter={filter}
					liveSeq={props.liveSeq}
					onOpenRun={openRun}
				/>
			)}
			{opened && (
				<StateDrawer
					view={view}
					opened={opened}
					onClose={() => setOpened(null)}
				/>
			)}
		</div>
	);
}

/** Whether a row's text holds the `/` filter (case ignored); every row when the filter is empty. */
export const matchesFilter = (filter: string, ...texts: string[]) => {
	const wanted = filter.trim().toLowerCase();
	return !wanted || texts.some((text) => text.toLowerCase().includes(wanted));
};
