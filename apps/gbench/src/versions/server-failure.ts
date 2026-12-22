// V1-51: what a run that failed on one of the bench's own servers (the original's, a version's) says beside its error:
// the first error its server's log holds, and, where that is a missing key or variable, how those servers get their
// environment. Reads the log's text only; knows the rule serverEnvironment (version-server.ts) applies.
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

/** How the bench's own servers get their environment, and what gives them the app's: the rules of serverEnvironment
 * (version-server.ts) and copyPathsOf (project-config.ts). */
export const BENCH_SERVERS_ENVIRONMENT =
	'the bench\'s servers run with the environment of the shell its instance started from (less GBENCH_ANTHROPIC_*) and the env file their langgraph.json names ("env": ".env"), copied from this checkout (where gbench.json has {"versions": {"copy": [...]}}, the files it lists instead): put the app\'s key in that env file or that shell, then gbench --stop and run again';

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
	const missing = said.find((line) => MISSING_SETTING.test(line));
	const first = missing ?? said.find((line) => ERROR_LINE.test(line));
	const isMissing = missing !== undefined || MISSING_SETTING.test(failed);
	return [
		...(first && !failed.includes(first)
			? [`  its server's log says: ${shortened(first)}`]
			: []),
		...(isMissing ? [`hint: ${BENCH_SERVERS_ENVIRONMENT}`] : []),
	];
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
