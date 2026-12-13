// A tab's mark, by one rule: the page behind it holds a record of this run that failed, was cut, or does not agree with
// another record. Each problem marks the one page that records it: a change with no write, Client; a value of another type
// than declared, State; a call that failed or was cut short, Calls; a task that failed, Graph.
import {
	type CallRow,
	isFailedModelCall,
	type RunDetail,
	type RunStateView,
} from "@graph-bench/contracts";
import { useClientMismatches } from "../client";
import { countOf } from "../lib/amount-words";
import type { PageTool } from "./page-tools";

export function useTabMarks(props: {
	graphId: string;
	run?: RunDetail;
	failedCalls: CallRow[];
	state?: RunStateView;
	liveSeq: number;
}): Partial<Record<PageTool, string>> {
	const { run, state } = props;
	const client = useClientMismatches(
		props.graphId,
		run?.name ?? "",
		props.liveSeq,
	);
	if (!run) return {};
	const failed = props.failedCalls.filter(isFailedModelCall).length;
	const cut = Object.values(run.stops ?? {}).flatMap((node) =>
		Object.entries(node).filter(([reason]) =>
			run.stopsAbnormal?.includes(reason),
		),
	);
	const cutBy = [...Map.groupBy(cut, ([reason]) => reason)].map(
		([reason, held]) =>
			`${held.reduce((sum, [, count]) => sum + count, 0)} ended by ${reason}`,
	);
	const tasks = run.tasks.filter((task) => task.error).length;
	const said = (...words: (string | false)[]) =>
		words.filter(Boolean).join(", ") || undefined;
	return {
		client: said(
			client.count > 0 &&
				`${countOf(client.count, "change")} with no state write${client.looked.length ? ` (${client.looked.join(", ")})` : ""}`,
		),
		state: said(
			(state?.mismatches.length ?? 0) > 0 &&
				`${countOf(state?.mismatches.length ?? 0, "value")} of another type than declared`,
		),
		calls: said(failed > 0 && countOf(failed, "failed call"), ...cutBy),
		graph: said(tasks > 0 && countOf(tasks, "failed task")),
	};
}

export function TabMark(props: { tool: PageTool; words?: string }) {
	if (!props.words) return null;
	return (
		<span
			className="tab-warn"
			data-testid={`${props.tool}-mark`}
			title={props.words}
			role="img"
			aria-label={props.words}
		>
			⚠
		</span>
	);
}
