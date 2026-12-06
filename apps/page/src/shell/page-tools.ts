// The page's five tools (calls#D22; State first, graph-bench-state#D11): their tabs in the top bar, `1`–`4` switch them; following never changes the one chosen.
import { useEffect, useState } from "react";
import { isPageKey } from "../lib/page-key";

export type PageTool = "state" | "graph" | "calls" | "cost" | "cache";

export const PAGE_TOOLS: readonly { tool: PageTool; label: string }[] = [
	{ tool: "state", label: "State" },
	{ tool: "graph", label: "Graph" },
	{ tool: "calls", label: "Calls" },
	{ tool: "cost", label: "Cost" },
	{ tool: "cache", label: "Cache" },
];

/** The tool chosen, kept for this tab so a reload restores it (experience-fixes#D16, v2-X10). */
const CHOSEN_TOOL_KEY = "gbench.tool";

const chosenToolOf = (kept: string | null): PageTool =>
	PAGE_TOOLS.find((each) => each.tool === kept)?.tool ?? "graph";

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
