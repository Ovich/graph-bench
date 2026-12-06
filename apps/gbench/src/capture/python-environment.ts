// The Python environment the project's server runs in, found for capture-hook#D31: `uv run python` in the project
// folder, then a `.venv` or `venv` beside `langgraph.json`, then `VIRTUAL_ENV`. A system Python is never one.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export interface PythonEnvironment {
	/** The folder a `.pth` file goes into. */
	sitePackages: string;
	/** The interpreter that runs there. */
	python: string;
	/** Which of the three ways found it, said in the y/n text. */
	foundBy: string;
}

/** How long `uv run` may take to answer; it can be syncing an environment. */
const UV_ANSWER_TIMEOUT_MS = 60_000;

/** Prints `venv` or `system`, the interpreter, then each site-packages folder, one per line. */
const ASK_INTERPRETER = [
	"import sys, site",
	"print('venv' if sys.prefix != sys.base_prefix else 'system')",
	"print(sys.executable)",
	String.raw`print('\n'.join(site.getsitepackages()))`,
].join(";");

/** What `uv run python` says about the project's environment, or nothing when uv is missing, fails or finds a system Python. */
export function environmentFromUv(
	folder: string,
): PythonEnvironment | undefined {
	const asked = spawnSync("uv", ["run", "python", "-c", ASK_INTERPRETER], {
		cwd: folder,
		encoding: "utf8",
		timeout: UV_ANSWER_TIMEOUT_MS,
		windowsHide: true,
	});
	if (asked.status !== 0) return undefined;
	const [kind, python, ...folders] = asked.stdout
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);
	const sitePackages = folders.find((folder) => /site-packages$/.test(folder));
	return kind === "venv" && python && sitePackages
		? { sitePackages, python, foundBy: "uv run python" }
		: undefined;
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

/** The services the finder asks: its default is the real `uv`; a caller may hand another. */
interface EnvironmentSources {
	fromUv: (folder: string) => PythonEnvironment | undefined;
	variables: NodeJS.ProcessEnv;
}

/** The project's Python environment, in D31's order; undefined when none answers. */
export function findPythonEnvironment(
	projectFolder: string,
	sources: EnvironmentSources = {
		fromUv: environmentFromUv,
		variables: process.env,
	},
): PythonEnvironment | undefined {
	const named = sources.variables.VIRTUAL_ENV;
	return (
		sources.fromUv(projectFolder) ??
		environmentInFolder(join(projectFolder, ".venv"), ".venv") ??
		environmentInFolder(join(projectFolder, "venv"), "venv") ??
		(named ? environmentInFolder(named, "VIRTUAL_ENV") : undefined)
	);
}
