// The key of a Run from the page (call-lab#D7): the app's own, read at each press from the env file its `langgraph.json`
// names. It is handed to that act alone: never kept, logged, printed or put in an answer.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SendKey } from "@graph-bench/contracts";
import { Capture } from "../capture";
import { envFileOf, langGraphConfigsBelow } from "../lib/langgraph-configs";

const CONFIG_FILE = "langgraph.json";
const KEY = "ANTHROPIC_API_KEY";
const BASE_URL = "ANTHROPIC_BASE_URL";

/** A variable's value as the env file sets it, a comment after an unquoted one left out; none when empty. */
function valueIn(text: string, key: string): string | undefined {
	const value = Capture.variableValue(text, key)?.replace(/(^|\s)#.*$/, "");
	return value?.trim() || undefined;
}

function envOf(config: string): string | undefined {
	try {
		const { env } = JSON.parse(readFileSync(config, "utf8")) as {
			env?: unknown;
		};
		return envFileOf({ folder: dirname(config), env }).text;
	} catch {
		return undefined;
	}
}

/** The key and base URL of the first `langgraph.json` of the folder whose env file holds the key. */
export function appKeyOf(folder: string): SendKey | undefined {
	const own = join(folder, CONFIG_FILE);
	const configs = new Set([
		...(existsSync(own) ? [own] : []),
		...langGraphConfigsBelow(folder),
	]);
	for (const config of configs) {
		const text = envOf(config);
		const apiKey = text === undefined ? undefined : valueIn(text, KEY);
		if (text === undefined || !apiKey) continue;
		const baseUrl = valueIn(text, BASE_URL);
		return { apiKey, ...(baseUrl ? { baseUrl } : {}) };
	}
	return undefined;
}
