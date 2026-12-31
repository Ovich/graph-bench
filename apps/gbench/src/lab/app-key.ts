// The key of a Run from the page (call-lab#D7): the app's own, read at each press from the env file its `langgraph.json`
// names (`reading/run-key.ts`). It is handed to that act alone: never kept, logged, printed or put in an answer.
import type { SendKey } from "@graph-bench/contracts";
import { appEnvValueOf } from "./reading/app-env";
import { runKeyAt } from "./reading/run-key";

/** The key and base URL of the first `langgraph.json` of the folder whose env file holds the key. */
export function appKeyOf(folder: string): SendKey | undefined {
	const at = runKeyAt(folder);
	const apiKey = at && appEnvValueOf(at.config, at.key);
	if (!at || !apiKey) return undefined;
	const baseUrl = appEnvValueOf(at.config, at.baseUrl);
	return { apiKey, ...(baseUrl ? { baseUrl } : {}) };
}
