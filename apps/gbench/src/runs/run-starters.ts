// Who started an outside run (D19): `metadata.started_by`, else its client's user-agent, else unknown.
import type { Run } from "@graph-bench/langgraph";
import { oneLine } from "../lib/command-lines";
import { BENCH_STARTER } from "./consts";

export function startedByOf(run: Run): string {
	const metadata = run.metadata ?? {};
	const said = metadata.started_by;
	// SECURITY.md: another client's words, printed on a line of their own: one line, no escapes, never a forged `next:`
	const saidLine = typeof said === "string" ? oneLine(said).trim() : "";
	if (saidLine !== "")
		return saidLine === BENCH_STARTER
			? "graph-bench (another folder)"
			: saidLine;
	const configurable = (
		run.kwargs as
			| { config?: { configurable?: Record<string, unknown> } }
			| undefined
	)?.config?.configurable;
	const userAgent = String(
		configurable?.["user-agent"] ?? configurable?.user_agent ?? "",
	);
	if (userAgent.startsWith("langgraph-sdk")) return "an SDK client";
	// a browser names its engine; Windows PowerShell says "Mozilla" without one (v3-F9)
	if (/(Chrome|Safari|Firefox|Edg)\//.test(userAgent))
		return "Studio or a browser";
	return "unknown";
}
