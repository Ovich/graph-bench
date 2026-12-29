// The key of a Run from the page (call-lab#D7): the app's own, read at each press from the env file its `langgraph.json`
// names, under the names the project's gbench.json gives them, else Anthropic's own. It is handed to that act alone: never kept, logged, printed or put in an answer.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SendKey } from "@graph-bench/contracts";
import { Capture } from "../capture";
import { envFileOf, langGraphConfigsBelow } from "../lib/langgraph-configs";
import { Versions } from "../versions";

const CONFIG_FILE = "langgraph.json";
const KEY = "ANTHROPIC_API_KEY";
const BASE_URL = "ANTHROPIC_BASE_URL";

/** What the app calls its key and base URL; a gbench.json that is refused: why. */
function namesOf(folder: string): { key: string; baseUrl: string } | string {
	try {
		const { lab } = Versions.placeOf(folder).config;
		return { key: lab?.key ?? KEY, baseUrl: lab?.baseUrl ?? BASE_URL };
	} catch (error) {
		return (error as Error).message;
	}
}

/** Why no key was found, in the page's words, and what to do about it. */
export function noKeyText(folder: string): string {
	const names = namesOf(folder);
	if (typeof names === "string") return names;
	return names.key === KEY
		? `No ${KEY} in the app's env file: add it to run, or say what the app calls it in gbench.json: { "lab": { "key": "<its name>" } }.`
		: `No ${names.key} in the app's env file, the name gbench.json gives its key: add it to run.`;
}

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
	const names = namesOf(folder);
	if (typeof names === "string") return undefined;
	const own = join(folder, CONFIG_FILE);
	const configs = new Set([
		...(existsSync(own) ? [own] : []),
		...langGraphConfigsBelow(folder),
	]);
	for (const config of configs) {
		const text = envOf(config);
		const apiKey = text === undefined ? undefined : valueIn(text, names.key);
		if (text === undefined || !apiKey) continue;
		const baseUrl = valueIn(text, names.baseUrl);
		return { apiKey, ...(baseUrl ? { baseUrl } : {}) };
	}
	return undefined;
}
