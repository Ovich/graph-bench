// L-7: a graph the app captured runs of, while no server serves it, is the app's: the page's menu holds it under the app
// and the CLI says it served by the app, never its down server's state.
import type { RunCountOfGraph } from "../records";

export const isServedByApp = (
	counted: Pick<RunCountOfGraph, "fromApp"> | undefined,
	state: string | undefined,
): boolean => Boolean(counted?.fromApp) && state !== "up";
