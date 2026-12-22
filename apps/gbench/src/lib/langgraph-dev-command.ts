// How a LangGraph project is served in dev (graph-bench-connect#D4, #D23): its language as its `langgraph.json` says it,
// its toolchain from the files beside it, one command per toolchain. Shared by the project's start line and by a
// version's own server (node-replay#D18), each giving its port.
import { existsSync } from "node:fs";
import { join } from "node:path";

export type ProjectLanguage = "js" | "python";

/** What runs the dev server: npx for JS; uv, a project venv, or a `langgraph` on the PATH for Python. */
type DevToolchain = "js" | "uv" | "venv" | "pip";

const LANGUAGE_OF_EXTENSION: Record<string, ProjectLanguage> = {
	ts: "js",
	mts: "js",
	js: "js",
	mjs: "js",
	cjs: "js",
	py: "python",
};

/** A graph's file's language, from its extension; Python when it names none (`src.dev.agent:graph`). */
export const languageOfGraphFile = (file: string): ProjectLanguage =>
	LANGUAGE_OF_EXTENSION[file.split(".").pop() ?? ""] ?? "python";

/** The file of a graph spec, `"./src/graph.py:graph"` → `./src/graph.py`. */
export function graphFileOf(spec: string): string {
	const colon = spec.lastIndexOf(":");
	return colon > 1 ? spec.slice(0, colon) : spec;
}

/** `node_version` says JS; else the first graph's file. */
export function languageOfLangGraphJson(
	fields: Record<string, unknown>,
): ProjectLanguage {
	if (fields.node_version !== undefined) return "js";
	const graphs =
		typeof fields.graphs === "object" && fields.graphs !== null
			? Object.values(fields.graphs as Record<string, unknown>)
			: [];
	const first = graphs.find((spec) => typeof spec === "string");
	return typeof first === "string"
		? languageOfGraphFile(graphFileOf(first))
		: "python";
}

const VENV_LANGGRAPH =
	process.platform === "win32"
		? ".venv\\Scripts\\langgraph.exe"
		: ".venv/bin/langgraph";

function devToolchainOf(
	language: ProjectLanguage,
	folder: string,
): DevToolchain {
	if (language === "js") return "js";
	if (
		["uv.lock", "pyproject.toml"].some((file) => existsSync(join(folder, file)))
	)
		return "uv";
	return existsSync(join(folder, VENV_LANGGRAPH)) ? "venv" : "pip";
}

/**
 * Served on loopback only, said outright (FIX11): `--host`, each CLI's own default (JS's `localhost`, where its server
 * listens on ::1, node-replay#D3; Python's `127.0.0.1`). `--no-reload`: an agent never needs the file watcher, which
 * doubles the process tree and its memory (and restarts the server on its own state writes).
 */
const devCommandBy = (port: number | string) => {
	const flags = `dev --no-browser --no-reload --host 127.0.0.1 --port ${port}`;
	return {
		js: `npx @langchain/langgraph-cli dev --no-browser --no-reload --host localhost --port ${port}`,
		uv: `uv run --with "langgraph-cli[inmem]" langgraph ${flags}`,
		venv: `${VENV_LANGGRAPH} ${flags}`,
		pip: `langgraph ${flags}`,
	} satisfies Record<DevToolchain, string>;
};

/** What starts a server when no project says which: either CLI, without its file watcher. */
export const START_SERVER_HINT =
	"start your server in its project: langgraph dev --no-reload (Python), npx @langchain/langgraph-cli dev --no-reload (JS)";

/** The dev command run in `folder`, on `port` (a number, or `{port}` for a template). */
export function langGraphDevCommand(
	language: ProjectLanguage,
	folder: string,
	port: number | string,
): string {
	return devCommandBy(port)[devToolchainOf(language, folder)];
}

/** Whether serving it needs `langgraph-cli` installed first: Python with neither uv nor a venv holding it. */
export const needsLangGraphCli = (
	language: ProjectLanguage,
	folder: string,
): boolean => devToolchainOf(language, folder) === "pip";

/** A LangGraph CLI's `dev` (JS `langgraphjs`/`langgraph-cli`, Python `langgraph`/`langgraph_cli`) up to its command's end. */
const DEV_WITHOUT_NO_RELOAD =
	/\b(?:langgraphjs|langgraph-cli|langgraph_cli|langgraph)(?:\.exe)?\s+dev\b(?![^&|;]*--no-reload)/g;

/** A serve command whose LangGraph `dev` runs without its file watcher: `--no-reload` added where it lacks it. */
export const withoutReload = (command: string): string =>
	command.replace(DEV_WITHOUT_NO_RELOAD, "$& --no-reload");
