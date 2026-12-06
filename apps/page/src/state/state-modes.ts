// The State tool's modes (graph-bench-large-state#D11, US1): snapshot · changes · thread; thread only for a thread with
// more than one run, and then its default; else changes.

export type StateMode = "snapshot" | "changes" | "thread";

export const modesOf = (runs: number): StateMode[] =>
	runs > 1 ? ["snapshot", "changes", "thread"] : ["snapshot", "changes"];

export const defaultModeOf = (runs: number): StateMode =>
	runs > 1 ? "thread" : "changes";
