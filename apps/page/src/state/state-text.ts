// The State tool's read path.

export const statePathOf = (graphId: string, runName: string) =>
	`/api/state/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}`;
