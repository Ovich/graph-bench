// The page's tools (one-design#D8: Client, State, Calls, then Graph, Cost, Cache; store-capture: Store): their tabs in the
// top bar, the same seven for every run from first paint (L-8: a tool with nothing shows its empty state), `1`–`7` switch
// them; following never changes the one chosen.
import { useEffect, useState } from "react";
import { isPageKey } from "../lib/page-key";

export type PageTool =
	| "client"
	| "state"
	| "graph"
	| "calls"
	| "cost"
	| "cache"
	| "store";

export const PAGE_TOOLS: readonly { tool: PageTool; label: string }[] = [
	{ tool: "client", label: "Client" },
	{ tool: "state", label: "State" },
	{ tool: "calls", label: "Calls" },
	{ tool: "graph", label: "Graph" },
	{ tool: "cost", label: "Cost" },
	{ tool: "cache", label: "Cache" },
	{ tool: "store", label: "Store" },
];

/** The tool chosen, kept for this tab so a reload restores it (experience-fixes#D16, v2-X10). */
const CHOSEN_TOOL_KEY = "gbench.tool";

const chosenToolOf = (kept: string | null): PageTool =>
	PAGE_TOOLS.find((each) => each.tool === kept)?.tool ?? "calls";

/** `toolAtLoad`: the tool the URL's hash names, ahead of the one kept, so the hash and the screen agree (v2-F14). */
export function usePageTool(
	toolAtLoad?: PageTool,
): [PageTool, (tool: PageTool) => void] {
	const [tool, setTool] = useState<PageTool>(
		() => toolAtLoad ?? chosenToolOf(sessionStorage.getItem(CHOSEN_TOOL_KEY)),
	);
	useEffect(() => {
		sessionStorage.setItem(CHOSEN_TOOL_KEY, tool);
	}, [tool]);
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (!isPageKey(event)) return;
			const chosen = PAGE_TOOLS[Number(event.key) - 1];
			if (chosen) setTool(chosen.tool);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
	return [tool, setTool];
}

/** The views not yet drawn over a range. */
const ONE_RUN_TOOLS = ["state", "graph", "cost", "cache", "store"] as const;
export type OneRunTool = (typeof ONE_RUN_TOOLS)[number];
export const isOverRange = (
	tool: PageTool,
): tool is Exclude<PageTool, OneRunTool> =>
	!(ONE_RUN_TOOLS as readonly PageTool[]).includes(tool);
