// The page's four tools (calls#D22): their tabs in the top bar, `1`–`4` switch them; following never changes the one chosen.
import { useEffect, useState } from "react";
import { isPageKey } from "../lib/page-key";

export type PageTool = "graph" | "calls" | "cost" | "cache";

export const PAGE_TOOLS: readonly { tool: PageTool; label: string }[] = [
	{ tool: "graph", label: "Graph" },
	{ tool: "calls", label: "Calls" },
	{ tool: "cost", label: "Cost" },
	{ tool: "cache", label: "Cache" },
];

export function usePageTool(): [PageTool, (tool: PageTool) => void] {
	const [tool, setTool] = useState<PageTool>("graph");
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
