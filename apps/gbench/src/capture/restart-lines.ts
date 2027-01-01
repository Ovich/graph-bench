// The server's restart, one ready line per shell (PowerShell, cmd, bash), so the human sets the hook's variables in
// the shell that starts the server rather than by hand: a Node server reads NODE_OPTIONS at its own start. The
// NODE_OPTIONS a line sets is the project's own value with our flag merged in (capture-hook#D32): what its env file sets
// and what the shell already carries, never replaced. A port still held by an earlier server is named, never stopped.
import { envFileOf } from "../lib/langgraph-configs";
import { type LangGraphJson, Project } from "../project";
import type { PlanSources } from "./capture-plan";
import { fileUrlOf } from "./hook-location";
import {
	CAPTURE_DIR_KEY,
	NODE_OPTIONS_KEY,
	variableValue,
} from "./reading/env-file";
import { composedNodeOptions, importFlagFor } from "./reading/node-options";

const powershellQuoted = (value: string) => `'${value.replaceAll("'", "''")}'`;
const bashQuoted = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;
const cmdQuoted = (value: string) => `"${value}"`;
/** Python's LangGraph CLI serving: `langgraph dev`, as uv or a venv runs it. */
const PYTHON_DEV = /\blanggraph(?:\.exe)?\s+dev\b/;

/** A process that holds an attached server's port: the restart has to wait for it to go. */
export interface PortHolder {
	port: number;
	pid: number;
	/** Its command line, shortened; null when the system did not say. */
	command: string | null;
}

/** What the restart lines read beyond the project: the shell's NODE_OPTIONS and who holds the servers' ports. */
interface RestartContext {
	nodeOptionsNow?: string;
	holders?: PortHolder[];
}

/** The project's NODE_OPTIONS (its env file's, then the shell's) with our flag merged in once. */
function mergedNodeOptions(
	config: LangGraphJson,
	flag: string,
	nodeOptionsNow = "",
): string {
	const { text, folder } = envFileOf(config);
	const options = {
		file: (text && variableValue(text, NODE_OPTIONS_KEY)) ?? "",
		shell: nodeOptionsNow,
		hookFlag: flag,
	};
	try {
		return composedNodeOptions({ ...options, loadersFrom: folder });
	} catch {
		// a loader not there: left as written, the server's own start says it
		return composedNodeOptions(options);
	}
}

/** The variables the hook needs in the server's process, in order. */
function variablesOf(
	config: LangGraphJson,
	sources: Pick<PlanSources, "hook" | "captureFolder">,
	nodeOptionsNow: string | undefined,
): Array<[string, string]> {
	const dir: [string, string] = [CAPTURE_DIR_KEY, sources.captureFolder];
	if (config.language !== "js") return [dir];
	const flag = importFlagFor(fileUrlOf(sources.hook.nodeFile));
	return [
		[NODE_OPTIONS_KEY, mergedNodeOptions(config, flag, nodeOptionsNow)],
		dir,
	];
}

/** A line per held port: the restart works only once that process is gone, and the human or the agent stops it. */
function heldLines(holders: PortHolder[]): string[] {
	return holders.map(
		(holder) =>
			`  stop pid ${holder.pid}${holder.command ? ` (${holder.command})` : ""} first; it holds :${holder.port}`,
	);
}

/** One line per shell that sets the variables and starts the server. */
export function restartLines(
	config: LangGraphJson,
	sources: Pick<PlanSources, "hook" | "captureFolder">,
	context: RestartContext = {},
): string[] {
	const variables = variablesOf(config, sources, context.nodeOptionsNow);
	const server = Project.startCommand(
		config,
		config.folder,
		context.holders?.[0]?.port,
	);
	const powershell = variables
		.map(([key, value]) => `$env:${key}=${powershellQuoted(value)}; `)
		.join("");
	// cmd: `set "KEY=value"` keeps the quotes inside the value as they are
	const cmd = variables
		.map(([key, value]) => `set "${key}=${value}" && `)
		.join("");
	const bash = variables
		.map(([key, value]) => `${key}=${bashQuoted(value)} `)
		.join("");
	// T125: a Python server tells its folder by `--config <full path>` alone on Windows (README): the line gives it
	const configOf = (quoted: (value: string) => string) =>
		config.language === "python" &&
		PYTHON_DEV.test(server) &&
		!/\s(?:--config|-c)[= ]/.test(server)
			? ` --config ${quoted(config.configFile)}`
			: "";
	return [
		...heldLines(context.holders ?? []),
		"restart your server with the hook's variables set, one line per shell (keep your own flags, e.g. --host, in place of the default command):",
		`  PowerShell: ${powershell}${server}${configOf(powershellQuoted)}`,
		`  cmd:        ${cmd}${server}${configOf(cmdQuoted)}`,
		`  bash:       ${bash}${server}${configOf(bashQuoted)}`,
	];
}
