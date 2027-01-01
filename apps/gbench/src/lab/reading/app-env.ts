// The app's env file, the one a `langgraph.json` names (call-lab#D7): what a variable of it is set to.
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { variableValue } from "../../capture/reading";
import { envFileOf } from "../../lib/langgraph-configs";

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

/** A variable's value in the env file `config` names, a comment after an unquoted one left out; none when empty. */
export function appEnvValueOf(config: string, key: string): string | undefined {
	const text = envOf(config);
	const value = text && variableValue(text, key)?.replace(/(^|\s)#.*$/, "");
	return value?.trim() || undefined;
}
