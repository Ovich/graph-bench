// Whether the page's Run has the app's key (call-lab#D7), and where it is: which `langgraph.json`'s env file holds it,
// under the names the project's gbench.json gives, else Anthropic's own. Never the key (page-apart#D8): the Run takes it.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { langGraphConfigsBelow } from "../../lib/langgraph-configs";
import { VersionsReading } from "../../versions/reading";
import { appEnvValueOf } from "./app-env";

const CONFIG_FILE = "langgraph.json";
const KEY = "ANTHROPIC_API_KEY";
const BASE_URL = "ANTHROPIC_BASE_URL";

/** What the app calls its key and base URL; a gbench.json that is refused: why. */
function namesOf(folder: string): { key: string; baseUrl: string } | string {
	try {
		const { lab } = VersionsReading.placeOf(folder).config;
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

/** The first `langgraph.json` of the folder whose env file holds the key, and what the key and the base URL are called there. */
export function runKeyAt(
	folder: string,
): { config: string; key: string; baseUrl: string } | undefined {
	const names = namesOf(folder);
	if (typeof names === "string") return undefined;
	const own = join(folder, CONFIG_FILE);
	const config = [
		...(existsSync(own) ? [own] : []),
		...langGraphConfigsBelow(folder),
	].find((each) => appEnvValueOf(each, names.key));
	return config ? { config, ...names } : undefined;
}
