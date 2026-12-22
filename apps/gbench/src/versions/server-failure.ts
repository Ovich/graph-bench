// V1-51: what a run that failed on one of the bench's own servers (the original's, a version's) says beside its error:
// the first error its server's log holds, and, where that is a missing key or variable, that variable by name and the
// three ways to give it to those servers, never the log alone. Reads the log's text only.
import { readFileSync } from "node:fs";

/** A key or variable the graph looked for and did not find, in a JS or Python server's words. */
const MISSING_SETTING =
	/(?:api[_ -]?key|token|credential|secret|environment variable)\S*[^\n]*?\b(?:not found|missing|not set|is required|is empty|undefined)\b|\b(?:missing|no)\s+(?:\S+\s+)?(?:api[_ -]?key|credentials?|environment variable)\b|KeyError: ['"][A-Z][A-Z0-9_]*['"]/i;
/** A line that says an error: `Error:`, a named error or exception, a traceback. */
const ERROR_LINE = /\b\w*(?:Error|Exception)\b|\bTraceback\b|\berror\b/i;
// ANSI colour codes the dev servers write
// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape is what is stripped
const COLOUR = /\u001b\[[0-9;]*m/g;
const SHOWN_CHARS = 240;
/** On Windows a relay writes the server's output to its log: what it said as the run failed may land just after. */
const LOG_SETTLE_MS = 1_000;
const LOG_SETTLE_STEP_MS = 100;

/** A variable named in the error: `KeyError: 'X'`, or an upper-case name ending as a key, token or secret does. */
const NAMED_VARIABLE =
	/KeyError: ['"]([A-Z][A-Z0-9_]*)['"]|\b([A-Z][A-Z0-9]*_[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|URL))\b/;
/** A provider's key said in words, `Anthropic API key not found`: its usual variable, `ANTHROPIC_API_KEY`. */
const PROVIDER_KEY = /\b([A-Za-z]+) API key\b/;

/**
 * How the bench's own servers get their environment, the three ways to give them a variable (the rules of
 * serverEnvironment in version-server.ts and copyPathsOf in project-config.ts); the session's words for V1-51.
 */
export function benchServersEnvironmentHint(variable: string): string {
	return `hint: ${variable} is not in the bench's server's environment: it runs with the shell gbench's instance started from (less GBENCH_ANTHROPIC_*) and the env file its langgraph.json names, copied from this checkout; give ${variable} in that env file, or in a file gbench.json lists as {"versions": {"copy": [".env"]}}, or in the shell gbench runs in, then gbench --stop and run again`;
}

/** The lines a failed run on a bench server adds to its error: its log's first error, and the environment's rule. */
export async function serverFailureLines(
	log: string | undefined,
	failed: string,
): Promise<string[]> {
	let said = logLinesOf(log);
	for (
		let waited = 0;
		log &&
		!said.some((line) => ERROR_LINE.test(line)) &&
		waited < LOG_SETTLE_MS;
		waited += LOG_SETTLE_STEP_MS
	) {
		await Bun.sleep(LOG_SETTLE_STEP_MS);
		said = logLinesOf(log);
	}
	const missing =
		said.find((line) => MISSING_SETTING.test(line)) ??
		(MISSING_SETTING.test(failed) ? failed : undefined);
	const first =
		said.find((line) => line === missing) ??
		said.find((line) => ERROR_LINE.test(line));
	return [
		...(first && !failed.includes(first)
			? [`  its server's log says: ${shortened(first)}`]
			: []),
		...(missing
			? [benchServersEnvironmentHint(missingVariableOf(missing))]
			: []),
	];
}

/** The variable a missing-setting line names, or its provider's usual key; else words for it. */
function missingVariableOf(line: string): string {
	const named = NAMED_VARIABLE.exec(line);
	if (named) return (named[1] ?? named[2]) as string;
	const provider = PROVIDER_KEY.exec(line)?.[1];
	return provider ? `${provider.toUpperCase()}_API_KEY` : "the key it lacked";
}

/** The log's lines since its server started, its header (`# <time> <command>`) left out; none where it can't be read. */
function logLinesOf(log: string | undefined): string[] {
	if (!log) return [];
	try {
		return readFileSync(log, "utf8")
			.replace(COLOUR, "")
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line && !line.startsWith("# "));
	} catch {
		return [];
	}
}

const shortened = (line: string): string =>
	line.length > SHOWN_CHARS ? `${line.slice(0, SHOWN_CHARS - 1)}…` : line;
