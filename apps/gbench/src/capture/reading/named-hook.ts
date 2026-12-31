// The hook the project's own files name: whether its env file turns the capture on, and of which build it is. Files read,
// no process started.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { envFileOf } from "../../lib/langgraph-configs";
import type { LangGraphJson } from "../../project/reading";
import {
	CAPTURE_DIR_KEY,
	hasNodeImport,
	NODE_OPTIONS_KEY,
	variableValue,
} from "./env-file";
import { ourHookFileIn } from "./node-options";

export interface PythonEnvironment {
	/** The folder a `.pth` file goes into. */
	sitePackages: string;
	/** The interpreter that runs there. */
	python: string;
	/** Which of the three ways found it, said in the y/n text. */
	foundBy: string;
}

/** A virtual environment's own folder read as an environment: its interpreter and its `site-packages`. */
export function environmentInFolder(
	venvFolder: string,
	foundBy: string,
): PythonEnvironment | undefined {
	if (!existsSync(join(venvFolder, "pyvenv.cfg"))) return undefined;
	const windows = existsSync(join(venvFolder, "Scripts"));
	const python = windows
		? join(venvFolder, "Scripts", "python.exe")
		: join(venvFolder, "bin", "python");
	const libFolder = join(venvFolder, windows ? "Lib" : "lib");
	const sitePackages = windows
		? join(libFolder, "site-packages")
		: readdirSync(libFolder, { withFileTypes: true })
				.filter(
					(entry) => entry.isDirectory() && entry.name.startsWith("python"),
				)
				.map((entry) => join(libFolder, entry.name, "site-packages"))
				.find((candidate) => existsSync(candidate));
	return sitePackages && existsSync(sitePackages)
		? { sitePackages, python, foundBy }
		: undefined;
}

/** The `.pth` file capture adds to a Python environment, named for what it is. */
export const PTH_FILE_NAME = "graph_bench_capture.pth";

/** `env` given in langgraph.json as an object: nothing to write, the lines placed there by hand. */
export const isEnvInline = (config: LangGraphJson): boolean =>
	typeof config.env === "object" && config.env !== null;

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
