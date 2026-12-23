// The tool a graph opens on, decided once per graph as its run is known (graph-bench-state#D11). An app run has no Agent
// Server behind it (app-project#1261): Graph, State and Client have nothing of it, so it opens on Calls (L-b), even
// over a kept tool; a graph run keeps the tool the hash, Back or the human named.
import type { PageTool } from "./page-tools";

/** The tools that show an app run's data. */
const APP_RUN_TOOLS: readonly PageTool[] = ["calls", "cost", "cache", "store"];

export function openingToolOf(opening: {
	tool: PageTool;
	/** The tool was named (the hash, Back, the human while the run was read): kept where it shows the run. */
	isToolKept: boolean;
	isAppRun: boolean;
	runsOnThread: number;
	isGraphUp: boolean;
}): PageTool {
	if (opening.isAppRun)
		return opening.isToolKept && APP_RUN_TOOLS.includes(opening.tool)
			? opening.tool
			: "calls";
	if (opening.isToolKept) return opening.tool;
	if (opening.runsOnThread > 1) return "state";
	return opening.isGraphUp ? "graph" : "calls";
}
