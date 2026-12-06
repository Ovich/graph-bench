// The State tool (graph-bench-large-state#D11, #D18, prototype #1108 story "proposed: state modes"): one header bar
// (snapshot · changes · thread, the address, the `/` filter, the keys) over the mode's rows; every value from
// `/api/state` (`State.view`, `State.snapshot`, `State.channelLog`).
import type { RunStateView } from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { copyText } from "../lib/json-viewer";
import { isTextField } from "../lib/text-field";
import { useReadJson } from "../lib/use-read-json";
import { ChangesMode } from "./changes";
import { type OpenedDrawer, StateDrawer } from "./state-drawers";
import { defaultModeOf, modesOf, type StateMode } from "./state-modes";
import { SnapshotMode } from "./state-snapshot";
import { statePathOf, usd } from "./state-text";
import { ThreadMode } from "./state-thread";
import "./state-tool.css";

/** The mode the person chose on a thread: kept while another run of it is read, so opening a run keeps Changes. */
type ChosenMode = { thread: string; mode: StateMode };

export function StateTool(props: {
	graphId: string;
	runName: string;
	liveSeq: number;
	/** show a run of the graph in the page: the address and the run picker follow (US3, US5) */
	onOpenRun: (run: string) => void;
}) {
	const [chosen, setChosen] = useState<ChosenMode>();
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
			mode={
				chosen?.thread === threadKeyOf(reading.value)
					? chosen.mode
					: defaultModeOf(reading.value.runs.length)
			}
			onMode={(mode) => setChosen({ thread: threadKeyOf(reading.value), mode })}
			onOpenRun={props.onOpenRun}
		/>
	);
}

const threadKeyOf = (view: RunStateView) => `${view.graphId}/${view.threadId}`;

/** The rows the keys move over: every `[data-row]` shown. */
const rowsIn = (root: HTMLElement) =>
	[...root.querySelectorAll<HTMLElement>("[data-row]")].filter(
		(row) => row.offsetParent !== null,
	);

function StateModes(props: {
	view: RunStateView;
	liveSeq: number;
	mode: StateMode;
	onMode: (mode: StateMode) => void;
	onOpenRun: (run: string) => void;
}) {
	const { view, mode } = props;
	const [filter, setFilter] = useState("");
	const [opened, setOpened] = useState<OpenedDrawer | null>(null);
	/** the channel Changes asked Thread's log to open on */
	const [logChannel, setLogChannel] = useState<string>();
	const root = useRef<HTMLDivElement>(null);
	const filterField = useRef<HTMLInputElement>(null);
	// `/` is the State filter's while the tool is shown, wherever the focus is: before the page's address field (US1, US5)
	useEffect(() => {
		const onSlash = (event: KeyboardEvent) => {
			if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey)
				return;
			if (
				isTextField(event.target) ||
				event.target instanceof HTMLSelectElement
			)
				return;
			event.preventDefault();
			filterField.current?.focus();
		};
		window.addEventListener("keydown", onSlash, true);
		return () => window.removeEventListener("keydown", onSlash, true);
	}, []);
	const run =
		view.runs.find((each) => each.run === view.run) ?? view.runs.at(-1);
	if (!run) return null;
	const openRun = (name: string) => {
		props.onMode("changes");
		props.onOpenRun(name);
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
		// Enter is the row's own (StateRow)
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
							onClick={() => props.onMode(each)}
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
					onOpenLog={(channel) => {
						setLogChannel(channel);
						props.onMode("thread");
					}}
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
					logChannel={logChannel}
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
