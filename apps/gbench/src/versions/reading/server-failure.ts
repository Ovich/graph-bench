// V1-51: what a run that failed on one of the bench's own servers (the original's, a version's) says beside its error:
// the first error its server's log holds, and, where that is a missing key or variable, that variable by name and the
// three ways to give it to those servers, never the log alone; and, while one starts, what its log says of why it never
// answered (a module missing, the error it ended on). Reads the log's text only.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, win32 } from "node:path";
import { oneLine } from "../../lib/command-lines";
import { isMissingSetting, missingVariableOf } from "../../lib/missing-setting";

/** A line that says an error: `Error:`, a named error or exception, a traceback. */
const ERROR_LINE = /\b\w*(?:Error|Exception)\b|\bTraceback\b|\berror\b/i;
// ANSI colour codes the dev servers write
// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape is what is stripped
const COLOUR = /\u001b\[[0-9;]*m/g;
const SHOWN_CHARS = 240;
/** On Windows a relay writes the server's output to its log: what it said as the run failed may land just after. */
const LOG_SETTLE_MS = 1_000;
const LOG_SETTLE_STEP_MS = 100;

/**
 * How the bench's own servers get their environment, the three ways to give them a variable (the rules of
 * serverEnvironment in version-server.ts and copyPathsOf in project-config.ts); the session's words for V1-51.
 */
function benchServersEnvironmentHint(variable: string): string {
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
		said.find((line) => isMissingSetting(line)) ??
		(isMissingSetting(failed) ? failed : undefined);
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

/** What Node and uvicorn close on after an error, never the error itself. */
const SIGN_OFF = /^Node\.js v\d|\bApplication startup failed\. Exiting\./;
/** V1-50: uv's reason for starting nothing: the package absent, else the line it marks. Its hints come after. */
const uvErrorIn = (said: readonly string[]): string | undefined =>
	said.map(packageAbsentClauseOf).find(Boolean) ??
	said.find((line) => line.startsWith("× "));
/** uv wraps its reason over several lines, drawn as a tree: the clause that names the package, alone. */
const packageAbsentClauseOf = (line: string): string | undefined =>
	/\S+ was not found in the package registry\b/.exec(line)?.[0];
/** What LangGraph's JS server writes before an error, `error:   ▪ `. */
const LEVEL_MARK = /^error:\s+▪\s+/;
/** langgraph_api's own line for a graph that did not load, the error in it, whole tracebacks and its sign-off after it. */
const GRAPH_NOT_LOADED =
	/\bGraph '[^']*' failed to load: (.+?)(?:\s+\[langgraph_api\b.*)?$/;
const graphLoadErrorIn = (said: readonly string[]): string | undefined =>
	said.map((line) => GRAPH_NOT_LOADED.exec(line)?.[1]).find(Boolean);

/**
 * V7-4: the error a server's log ends on: its last line saying an error, else its last line; none where it holds none.
 * Quoted as a clause of a line of its own, a source line's closing `;` is left out (V8-7).
 */
export function lastErrorLineOf(log: string): string | undefined {
	const line = endingLineOf(log);
	return line && quoted(line);
}

const quoted = (line: string): string =>
	shortened(line.replace(LEVEL_MARK, "").replace(/;+$/, ""));

/**
 * On Windows langgraph_api reads its core's address file while the core may still hold it, and ends on the refusal
 * (embedded_core.py `_wait_for_address` waits only for a file not there yet): a start lost to timing, never the code's.
 */
const ADDRESS_FILE_HELD =
	/^PermissionError: .*langgraph-core-[^\\/]+[\\/]+address['"]?$/;
export const endedOnItsAddressFile = (log: string): boolean =>
	ADDRESS_FILE_HELD.test(endingLineOf(log) ?? "");

function endingLineOf(log: string): string | undefined {
	return causeLineOf(log) ?? proseOf(saidAtEndOf(log)).at(-1);
}

const saidAtEndOf = (log: string): string[] =>
	logLinesOf(log).filter((line) => !SIGN_OFF.test(line));

const proseOf = (said: readonly string[]): string[] =>
	said.filter((line) => !CODE_FRAME.test(line));

/** A last line that says why, though it names no error. */
const SAYS_WHY =
	/\b(?:cannot|can't|could not|failed|not found|not set|missing|refused)\b/i;

/** The line of a log that says why its server ended; none where no line does. */
function causeLineOf(log: string): string | undefined {
	const said = saidAtEndOf(log);
	const own = uvErrorIn(said) ?? graphLoadErrorIn(said);
	if (own) return own;
	const prose = proseOf(said);
	const marked = said.findLast((line) => MARKED_FRAME_LINE.test(line));
	const last = prose.at(-1);
	return (
		prose.findLast((each) => ERROR_LINE.test(each)) ??
		marked?.replace(MARKED_FRAME_LINE, "") ??
		(last && SAYS_WHY.test(last) ? last : undefined)
	);
}

/** The lines of a log said where none says why. */
const END_LINES = 3;

/**
 * What a server that ended says of why, as it goes after "its server ended before it answered": the cause its log ends on,
 * else the log's last lines, so that it is never said without either.
 */
export function serverEndOf(log: string): { words: string; cause?: string } {
	const line = causeLineOf(log);
	if (line) {
		const cause = quoted(line);
		return { words: `: ${cause}`, cause };
	}
	const last = saidAtEndOf(log).slice(-END_LINES).map(quoted);
	return {
		words: last.length
			? `, saying no error; its log ends: ${last.join(" · ")}`
			: ", and wrote nothing to its log",
	};
}

/** V9-3: a code frame's line (`> 1 | throw …`, `  2 | …`, `    |   ^`): the source around an error, never the error itself. */
const CODE_FRAME = /^(?:>\s*)?\d*\s*\|/;
/** The frame's line the error points at, its gutter (`> 1 | `) matched to be left out. */
const MARKED_FRAME_LINE = /^>\s*\d+\s*\|\s?/;

/** Node's own word for the error under another, as it prints one: `[cause]: Error: …`, the deepest last. */
const CAUSE = /^\[cause\]:\s*(.+?)(?:\s*\{)?$/;
/** A line that opens on the error's name, or, as Python ends a traceback, on its class by its module. */
const NAMED_ERROR = /^\w*(?:Error|Exception)\b|^(?:\w+\.)+[A-Z]\w*: /;

/** Why a server still up answered an error: what its log says since `from` bytes, the deepest cause where it gives one. */
export function answeredErrorIn(
	log: string | undefined,
	from: number,
): string | undefined {
	const said = logLinesOf(log, from).filter((line) => !CODE_FRAME.test(line));
	const line =
		said.map((each) => CAUSE.exec(each)?.[1]).findLast(Boolean) ??
		said.findLast((each) => NAMED_ERROR.test(each));
	return line && shortened(line.replace(/\s*\{$/, ""));
}

/** How far a server's log is written, to read later what it says from then on. */
export const logSizeOf = (log: string | undefined): number =>
	log && existsSync(log) ? statSync(log).size : 0;

/** The log's lines since its server started, or since `from` bytes, its header (`# <time> <command>`) left out; none where it can't be read. */
function logLinesOf(log: string | undefined, from = 0): string[] {
	if (!log) return [];
	try {
		return readFileSync(log)
			.subarray(from)
			.toString("utf8")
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

/** An installer's own words for a package its registry doesn't have: npm's and pnpm's, yarn's, uv's. */
const PACKAGE_ABSENT =
	/\b404 Not Found\b|\bis not in the npm registry\b|https?:\S+: Not found\b|\bnot found in the package registry\b/;
export const saysPackageAbsent = (said: string): boolean =>
	PACKAGE_ABSENT.test(said);

/** The error an install's log says: the package absent where it says one, else its first line of an error. */
export function installErrorIn(log: string): string | undefined {
	const said = logLinesOf(log).filter((line) => !/ code E\w+$/.test(line));
	const line =
		said.find(saysPackageAbsent) ?? said.find((each) => ERROR_LINE.test(each));
	return line && shortened(packageAbsentClauseOf(line) ?? line);
}

const MODULE_MISSING =
	/^.*(?:ModuleNotFoundError: |Cannot find (?:module|package) ['"]|No module named ['"]).*$/m;
/** A server that says so and nothing more for so long is not coming: one that only notes it goes on starting. */
const SILENT_AFTER_MS = 3_000;

/** The line in which a starting server says a module is missing, once it is over or has said nothing since for a while. */
export function missingModuleIn(
	log: string,
): (isOver: boolean) => string | undefined {
	let read = { size: 0, at: performance.now() };
	return (isOver) => {
		const { size } = statSync(log);
		if (size !== read.size) read = { size, at: performance.now() };
		if (!isOver && performance.now() - read.at < SILENT_AFTER_MS)
			return undefined;
		const [said] = MODULE_MISSING.exec(readFileSync(log, "utf8")) ?? [];
		const loading = said && graphLoadErrorIn(logLinesOf(log));
		const line = loading && MODULE_MISSING.test(loading) ? loading : said;
		return line && oneLine(line).trim().replace(LEVEL_MARK, "").slice(0, 300);
	};
}

/** The longest path a Windows program opens where the system's long paths are off, its closing NUL counted. */
const WINDOWS_PATH_LIMIT = 260;

/**
 * The file of a Python module a line says is missing, where it is there at a path Windows opens only with its long paths
 * on: a version's packages sit deep under the bench's home. None for any other cause.
 */
export function tooLongPathOf(
	line: string,
	folders: readonly string[],
	platform: NodeJS.Platform = process.platform,
): string | undefined {
	const [, module] = /No module named ['"]([^'"]+)/.exec(line) ?? [];
	if (platform !== "win32" || !module) return undefined;
	const path = module.split(".");
	const name = path.pop() as string;
	return folders
		.flatMap((folder) => [
			join(folder, ".venv", "Lib", "site-packages"),
			join(folder, "src"),
			folder,
		])
		.map((root) => join(root, ...path))
		.filter((parent) => existsSync(parent))
		.flatMap((parent) =>
			readdirSync(parent)
				.filter((each) => each === name || each.startsWith(`${name}.`))
				.map((each) =>
					each === name
						? join(parent, each, "__init__.py")
						: join(parent, each),
				),
		)
		.find((file) => file.length >= WINDOWS_PATH_LIMIT && existsSync(file));
}

/**
 * Whether the module a line says is missing is the code's own to put right: a file by its path, a module of its own folders,
 * or a package its package.json never names. Any other, an install may bring.
 */
export function isItsOwnModule(
	line: string,
	folders: readonly string[],
): boolean {
	const [, name = ""] =
		/(?:No module named|Cannot find (?:module|package)) ['"]([^'"]+)/.exec(
			line,
		) ?? [];
	if (/[\\/]node_modules[\\/]/.test(name)) return false;
	if (/^(?:\.|file:)/.test(name) || win32.isAbsolute(name)) return true;
	if (line.includes("No module named")) {
		const [top = ""] = name.split(".");
		return folders.some((folder) =>
			[top, `${top}.py`, `src/${top}`].some((each) =>
				existsSync(join(folder, each)),
			),
		);
	}
	const [scope = "", rest = ""] = name.split("/");
	const named = scope.startsWith("@") ? `${scope}/${rest}` : scope;
	const manifests = folders
		.map((folder) => join(folder, "package.json"))
		.filter((path) => existsSync(path));
	return (
		manifests.length > 0 &&
		!manifests.some((path) =>
			readFileSync(path, "utf8").includes(JSON.stringify(named)),
		)
	);
}
