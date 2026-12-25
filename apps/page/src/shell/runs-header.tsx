// The top line: the time and the graphs shown, the views, and what is shown in figures: runs, model calls, cost, failed.
import type { RangeTotals } from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { countOf } from "../lib/amount-words";
import { useKeyboardTip } from "../lib/explained";
import { releaseFocusAfterPointer } from "../lib/page-key";
import { useTopLineEnd } from "../lib/top-line-end";
import { costWordsOf, type TimeRange, TimeRangeButton } from "../runs";
import { TOOL_ICONS } from "./icons";
import { PAGE_TOOLS, type PageTool } from "./page-tools";

export function RunsHeader(props: {
	range: TimeRange;
	onRange: (range: TimeRange) => void;
	/** The graphs filter. */
	graphs: ReactNode;
	/** Those it keeps; none, every graph. */
	kept: string[];
	tool: PageTool;
	onTool: (tool: PageTool) => void;
	/** None while they are read. */
	totals?: RangeTotals;
	/** The next failed run, or the next that waits. */
	onNext: (status: "failed" | "waiting") => void;
}) {
	const topLineEnd = useTopLineEnd();
	return (
		<header className="hd" data-component="top-bar">
			<TimeRangeButton range={props.range} onRange={props.onRange} />
			{props.graphs}
			<div className="tabs" role="tablist" data-component="tool-tabs">
				{/* L-8: every tool's tab from first paint, whatever is read yet */}
				{PAGE_TOOLS.map((each, index) => (
					<ToolTab
						key={each.tool}
						tool={each.tool}
						label={each.label}
						toolKey={index + 1}
						isOn={props.tool === each.tool}
						onTool={props.onTool}
					/>
				))}
			</div>
			<span className="grow" />
			{props.totals && props.totals.runs > 0 && (
				<RangeFacts
					totals={props.totals}
					kept={props.kept}
					onNext={props.onNext}
				/>
			)}
			{topLineEnd}
		</header>
	);
}

/** A tool's tab: its icon, its name; reached by the keyboard, its name and key said in a tip (D1-3). */
function ToolTab(props: {
	tool: PageTool;
	label: string;
	/** The digit that opens it. */
	toolKey: number;
	isOn: boolean;
	onTool: (tool: PageTool) => void;
}) {
	const says = `${props.label} (${props.toolKey})`;
	const { reached, tip } = useKeyboardTip(says);
	return (
		<button
			type="button"
			role="tab"
			aria-selected={props.isOn}
			className={props.isOn ? "tab on" : "tab"}
			data-testid={`tool-tab-${props.tool}`}
			title={says}
			{...reached}
			onClick={(event) => {
				props.onTool(props.tool);
				releaseFocusAfterPointer(event);
			}}
		>
			{TOOL_ICONS[props.tool]}
			<span className="tab-label">{props.label}</span>
			{tip}
		</button>
	);
}

/** What is shown, in figures; a figure not known says so. */
function RangeFacts(props: {
	totals: RangeTotals;
	kept: string[];
	onNext: (status: "failed" | "waiting") => void;
}) {
	const { totals, kept, onNext } = props;
	const cost = costWordsOf(totals);
	// whole runs, those that called a graph kept among them: so are their calls and their cost
	const withWords =
		kept.length === 0
			? undefined
			: `with ${kept.length < 3 ? kept.join(" or ") : `one of ${kept.length} graphs`}`;
	const fact = (
		of: string,
		figure: number,
		one: string,
		many: string,
		more?: string,
	) => (
		<span className={`rf ${of}`}>
			<b>{figure.toLocaleString("en-US")}</b> {figure === 1 ? one : many}
			{more && (
				<>
					{" "}
					<span className="rf-with" title={more}>
						{more}
					</span>
				</>
			)}
		</span>
	);
	return (
		<div
			className="runfacts"
			data-testid="range-facts"
			data-component="range-facts"
		>
			{fact("runs", totals.runs, "run", "runs", withWords)}
			{(["failed", "waiting"] as const).map(
				(status) =>
					totals[status] > 0 && (
						<button
							key={status}
							type="button"
							className={`rf ${status}`}
							title={`runs that ${status === "failed" ? "failed" : "wait for an answer"}: press for the next one`}
							data-testid={`range-${status}`}
							onClick={(event) => {
								onNext(status);
								releaseFocusAfterPointer(event);
							}}
						>
							{totals[status].toLocaleString("en-US")} {status}
						</button>
					),
			)}
			{totals.withoutCalls === 0 ? (
				fact("calls", totals.calls, "model call", "model calls")
			) : (
				<span
					className="rf calls"
					title={`${countOf(totals.withoutCalls, "run")} whose calls were not kept: what they made and cost is not known`}
				>
					{totals.calls === 0 ? (
						"no model call kept"
					) : (
						<>
							<b>{totals.calls.toLocaleString("en-US")}</b>{" "}
							{totals.calls === 1 ? "model call" : "model calls"} kept
							<span className="rf-without">
								{" "}
								· {countOf(totals.withoutCalls, "run")} without
							</span>
						</>
					)}
				</span>
			)}
			<span className="rf cost" title={cost.title} data-testid="range-cost">
				<b>{cost.shown}</b>
			</span>
		</div>
	);
}
