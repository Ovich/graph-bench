// What `capture on` and `capture off` change in the human's project, worked out before anything is written, so
// the y/n shows the very lines (capture-hook#D10, D20, D21, D31, D32).
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { envFileOf } from "../lib/langgraph-configs";
import type { LangGraphJson } from "../project";
import {
	CAPTURE_DIR_KEY,
	hasNodeImport,
	NODE_OPTIONS_KEY,
	variableValue,
	withNodeImport,
	withoutNodeImport,
	withoutVariable,
	withVariable,
} from "./env-file";
import { fileUrlOf, type PinnedHook } from "./hook-location";
import { ourHookFileIn } from "./node-options";
import {
	environmentInFolder,
	type PythonEnvironment,
} from "./python-environment";

/** The `.pth` file capture adds to a Python environment, named for what it is. */
export const PTH_FILE_NAME = "graph_bench_capture.pth";

/** One file `capture on` writes or `capture off` changes. */
interface PlannedChange {
	path: string;
	/** The lines it will hold (on) or no longer hold (off), as the y/n shows them. */
	lines: string[];
	apply(): void;
}

/** What `capture on` or `off` would do here: the changes, or what the human must do by hand and why. */
export interface CapturePlan {
	changes: PlannedChange[];
	/** Set when nothing can be written: why, and the lines to place by hand. */
	byHand?: { why: string; lines: string[] };
	/** Facts the y/n names: which environment was found, by what. */
	notes: string[];
}

export interface PlanSources {
	hook: PinnedHook;
	captureFolder: string;
	environmentOf: (projectFolder: string) => PythonEnvironment | undefined;
}

/** `env` given in langgraph.json as an object: nothing to write, the lines placed there by hand. */
const isEnvInline = (config: LangGraphJson): boolean =>
	typeof config.env === "object" && config.env !== null;

const linesSetting = (text: string, keys: string[]): string[] =>
	text
		.split(/\r?\n/)
		.filter((line) =>
			keys.some((key) =>
				new RegExp(String.raw`^\s*(export\s+)?${key}\s*=`).test(line),
			),
		);

function envFileChange(
	file: string,
	next: string,
	keys: string[],
): PlannedChange {
	return {
		path: file,
		lines: linesSetting(next, keys),
		apply: () => writeFileSync(file, next),
	};
}

function pthLines(hook: PinnedHook): string[] {
	return [hook.pythonFolder, "import graph_bench_capture"];
}

function pthChange(
	environment: PythonEnvironment,
	hook: PinnedHook,
): PlannedChange {
	const path = join(environment.sitePackages, PTH_FILE_NAME);
	return {
		path,
		lines: pthLines(hook),
		apply: () => writeFileSync(path, `${pthLines(hook).join("\n")}\n`),
	};
}

export function planOn(
	config: LangGraphJson,
	sources: PlanSources,
): CapturePlan {
	const target = envFileOf(config);
	const dirLine = `${CAPTURE_DIR_KEY}=${sources.captureFolder}`;
	if (isEnvInline(config))
		return {
			changes: [],
			notes: [],
			byHand: {
				why: `${config.configFile} gives \`env\` as an object, not a file: add these to it`,
				lines:
					config.language === "js"
						? [
								`${NODE_OPTIONS_KEY}: --import "${fileUrlOf(sources.hook.nodeFile)}"`,
								`${CAPTURE_DIR_KEY}: ${sources.captureFolder}`,
							]
						: [`${CAPTURE_DIR_KEY}: ${sources.captureFolder}`],
			},
		};
	const current = target.text;
	if (config.language === "js") {
		const next = withVariable(
			withNodeImport(current, fileUrlOf(sources.hook.nodeFile)),
			CAPTURE_DIR_KEY,
			sources.captureFolder,
		);
		return {
			changes: [
				envFileChange(target.file, next, [NODE_OPTIONS_KEY, CAPTURE_DIR_KEY]),
			],
			notes: [],
		};
	}
	const environment = sources.environmentOf(config.folder);
	if (!environment)
		return {
			changes: [],
			notes: [],
			byHand: {
				why: "no virtual environment answered (a system Python, or conda without an active environment): create this file in your environment's site-packages, and put the second line in the server's env file",
				lines: [
					`${PTH_FILE_NAME}:`,
					...pthLines(sources.hook).map((line) => `  ${line}`),
					`${target.file}: ${dirLine}`,
				],
			},
		};
	return {
		changes: [
			pthChange(environment, sources.hook),
			envFileChange(
				target.file,
				withVariable(current, CAPTURE_DIR_KEY, sources.captureFolder),
				[CAPTURE_DIR_KEY],
			),
		],
		notes: [
			`python environment: ${environment.sitePackages} (found by ${environment.foundBy})`,
		],
	};
}

export function planOff(
	config: LangGraphJson,
	sources: PlanSources,
): CapturePlan {
	const target = envFileOf(config);
	const changes: PlannedChange[] = [];
	const notes: string[] = [];
	if (isEnvInline(config))
		return {
			changes,
			notes,
			byHand: {
				why: `${config.configFile} gives \`env\` as an object: remove ${CAPTURE_DIR_KEY} and, for Node, the --import in ${NODE_OPTIONS_KEY} from it`,
				lines: [],
			},
		};
	const current = target.text ?? "";
	const after = withoutVariable(withoutNodeImport(current), CAPTURE_DIR_KEY);
	if (after !== current)
		changes.push({
			path: target.file,
			lines: linesSetting(current, [NODE_OPTIONS_KEY, CAPTURE_DIR_KEY]).filter(
				(line) => line.includes(CAPTURE_DIR_KEY) || hasNodeImport(line),
			),
			// an env file the switch-on made, which ends with our line, goes with it; an empty one that was there stays
			apply: () =>
				after === "" && !current.endsWith("\n")
					? unlinkSync(target.file)
					: writeFileSync(target.file, after),
		});
	if (config.language === "python") {
		const environment = sources.environmentOf(config.folder);
		const pth = environment && join(environment.sitePackages, PTH_FILE_NAME);
		if (pth && existsSync(pth))
			changes.push({ path: pth, lines: [], apply: () => unlinkSync(pth) });
		else if (!environment)
			notes.push(
				`no virtual environment answered: if you placed ${PTH_FILE_NAME} yourself, remove it by hand`,
			);
	}
	return { changes, notes };
}

/**
 * Whether the server's env file names the capture (its folder line and, for Node, the hook's import): a file read, no
 * process started, so a server's state can say capture is on before its first graph call writes a file.
 */
export function isCaptureNamed(config: LangGraphJson): boolean {
	if (isEnvInline(config)) return false;
	const text = envFileOf(config).text ?? "";
	const named = variableValue(text, CAPTURE_DIR_KEY) !== undefined;
	return config.language === "js" ? named && hasNodeImport(text) : named;
}

/**
 * V3-2c: the build of the hook the project's server is set to load: `marks-loads` for a hook folder keyed by version and
 * content (T19 on, each load leaves `loaded/<pid>`), `older` for one keyed by version alone (0.2.x: no mark), `unknown`
 * when no hook is found (Python: no `.pth` in `.venv`, `venv` or `VIRTUAL_ENV`; `uv` is not asked, a status reads this).
 */
export function namedHookBuild(
	config: LangGraphJson,
	variables: NodeJS.ProcessEnv = process.env,
): "marks-loads" | "older" | "unknown" {
	const hookFile =
		config.language === "js"
			? ourHookFileIn(
					variableValue(envFileOf(config).text ?? "", NODE_OPTIONS_KEY) ?? "",
				)
			: pthHookFolderOf(config.folder, variables);
	if (hookFile === undefined) return "unknown";
	// `…/capture/<build>/node/capture.mjs` or `…/capture/<build>/python`
	const build = hookFile
		.replaceAll("\\", "/")
		.match(/\/capture\/([^/]+)\/(?:node\/capture\.mjs|python)\/?$/)?.[1];
	if (build === undefined) return "unknown";
	return /-[0-9a-f]{12}$/.test(build) && !build.includes("-dev-")
		? "marks-loads"
		: "older";
}

/** The hook folder the `.pth` of the project's environment adds to `sys.path`: its first line. */
function pthHookFolderOf(
	folder: string,
	variables: NodeJS.ProcessEnv,
): string | undefined {
	const environment =
		environmentInFolder(join(folder, ".venv"), ".venv") ??
		environmentInFolder(join(folder, "venv"), "venv") ??
		(variables.VIRTUAL_ENV
			? environmentInFolder(variables.VIRTUAL_ENV, "VIRTUAL_ENV")
			: undefined);
	if (!environment) return undefined;
	try {
		return readFileSync(join(environment.sitePackages, PTH_FILE_NAME), "utf8")
			.split(/\r?\n/)[0]
			?.trim();
	} catch {
		return undefined;
	}
}

/** Whether capture is switched on here: the lines in the env file and, for Python, the `.pth` in its environment. */
export function isCaptureOn(
	config: LangGraphJson,
	sources: PlanSources,
): boolean {
	if (isEnvInline(config)) return false;
	const text = envFileOf(config).text ?? "";
	// an env file copied from another checkout names that one's folder: not on here
	const named = variableValue(text, CAPTURE_DIR_KEY) === sources.captureFolder;
	if (config.language === "js") return named && hasNodeImport(text);
	const environment = sources.environmentOf(config.folder);
	return (
		named &&
		environment !== undefined &&
		existsSync(join(environment.sitePackages, PTH_FILE_NAME))
	);
}
