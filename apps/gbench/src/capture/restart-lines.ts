// The server's restart, one ready line per shell (PowerShell, cmd, bash), so the person sets the hook's variables in
// the shell that starts the server rather than by hand: a Node server reads NODE_OPTIONS at its own start.
import { Project, type ProjectConfig } from "../project";
import type { PlanSources } from "./capture-plan";
import { CAPTURE_DIR_KEY, NODE_OPTIONS_KEY } from "./env-file";
import { fileUrlOf } from "./hook-location";
import { importFlagFor } from "./node-options";

const powershellQuoted = (value: string) => `'${value.replaceAll("'", "''")}'`;
const bashQuoted = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

/** The variables the hook needs in the server's process, in order. */
function variablesOf(
	config: ProjectConfig,
	sources: Pick<PlanSources, "hook" | "captureFolder">,
): Array<[string, string]> {
	const dir: [string, string] = [CAPTURE_DIR_KEY, sources.captureFolder];
	return config.language === "js"
		? [[NODE_OPTIONS_KEY, importFlagFor(fileUrlOf(sources.hook.nodeFile))], dir]
		: [dir];
}

/** One line per shell that sets the variables and starts the server. */
export function restartLines(
	config: ProjectConfig,
	sources: Pick<PlanSources, "hook" | "captureFolder">,
): string[] {
	const variables = variablesOf(config, sources);
	const server = Project.startCommand(config, config.folder);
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
	return [
		"restart your server with the hook's variables set, one line per shell (keep your own flags, e.g. --host, in place of the default command):",
		`  PowerShell: ${powershell}${server}`,
		`  cmd:        ${cmd}${server}`,
		`  bash:       ${bash}${server}`,
	];
}
