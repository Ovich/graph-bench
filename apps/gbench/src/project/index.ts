// project (graph-bench-connect#D1): the person's LangGraph project as its `langgraph.json` says it: found from a
// folder, the command that serves it, what in it would keep it from serving. Files only: starts nothing (D7),
// writes nothing (D6), never throws.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { COMMAND_SAFE_GRAPH_ID, quotedWord } from "../lib/command-lines";

export type ProjectLanguage = "js" | "python";

export interface ProjectGraph {
	id: string;
	file: string;
	exportName: string;
	language: ProjectLanguage;
}

export interface ProjectConfig {
	configFile: string;
	folder: string;
	language: ProjectLanguage;
	graphs: ProjectGraph[];
	/** Why the file could not be read as a config, when it could not; its graphs are then empty. */
	unreadable?: string;
	/** Python's `dependencies`, as the file has it. */
	dependencies?: unknown;
	/** `env` as the file has it: a path to an env file, or the variables themselves. */
	env?: unknown;
}

const CONFIG_FILE = "langgraph.json";
const LANGUAGE_OF_EXTENSION: Record<string, ProjectLanguage> = {
	ts: "js",
	mts: "js",
	js: "js",
	mjs: "js",
	cjs: "js",
	py: "python",
};

/** graph-bench-connect#D4, #D23: one command per toolchain, never a branch across callers. */
const SERVE_FLAGS = "dev --no-browser --port 2024";
const START_COMMANDS = {
	js: `npx @langchain/langgraph-cli ${SERVE_FLAGS}`,
	uv: `uv run --with "langgraph-cli[inmem]" langgraph ${SERVE_FLAGS}`,
	pip: `langgraph ${SERVE_FLAGS}`,
} as const;
const PIP_INSTALL_LINE = `pip install "langgraph-cli[inmem]"`;

function toolchainOf(config: ProjectConfig): keyof typeof START_COMMANDS {
	if (config.language === "js") return "js";
	const uvProject = ["uv.lock", "pyproject.toml"].some((file) =>
		existsSync(join(config.folder, file)),
	);
	return uvProject ? "uv" : "pip";
}

/** `"./src/graph.py:graph"` → its file and export; the language from the extension. */
function graphOf(id: string, spec: unknown): ProjectGraph | undefined {
	if (typeof spec !== "string") return undefined;
	const colon = spec.lastIndexOf(":");
	const file = colon > 1 ? spec.slice(0, colon) : spec;
	const exportName = colon > 1 ? spec.slice(colon + 1) : "";
	const extension = file.split(".").pop() ?? "";
	return {
		id,
		file,
		exportName,
		language: LANGUAGE_OF_EXTENSION[extension] ?? "python",
	};
}

function read(configFile: string): ProjectConfig {
	const folder = dirname(configFile);
	const unreadable = (why: string): ProjectConfig => ({
		configFile,
		folder,
		language: "python",
		graphs: [],
		unreadable: why,
	});
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(configFile, "utf8"));
	} catch (error) {
		return unreadable(
			`does not parse as JSON (${error instanceof Error ? error.message : String(error)})`,
		);
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
		return unreadable("is not a JSON object");
	const fields = parsed as Record<string, unknown>;
	const graphsField =
		typeof fields.graphs === "object" && fields.graphs !== null
			? (fields.graphs as Record<string, unknown>)
			: {};
	const graphs = Object.entries(graphsField).flatMap(([id, spec]) => {
		const graph = graphOf(id, spec);
		return graph ? [graph] : [];
	});
	// node_version, or else the first graph's file, says the language (§3)
	const language: ProjectLanguage =
		fields.node_version !== undefined
			? "js"
			: (graphs[0]?.language ?? "python");
	return {
		configFile,
		folder,
		language,
		graphs,
		dependencies: fields.dependencies,
		env: fields.env,
	};
}

/** `langgraph.json` in `from`, then each parent up to the git root, else the drive root. */
function find(from: string): ProjectConfig | null {
	let folder = resolve(from);
	for (;;) {
		const candidate = join(folder, CONFIG_FILE);
		if (existsSync(candidate)) return read(candidate);
		const parent = dirname(folder);
		if (existsSync(join(folder, ".git")) || parent === folder) return null;
		folder = parent;
	}
}

/** graph-bench-connect#D4: runnable from `from`; `cd '<folder>'; ` first when the config lives elsewhere. */
function startCommand(config: ProjectConfig, from: string): string {
	const command = START_COMMANDS[toolchainOf(config)];
	const away = relative(resolve(from), config.folder) !== "";
	const cd = away
		? `cd ${quotedWord(config.folder) ?? `'${config.folder}'`}; `
		: "";
	return `${cd}${command}`;
}

/** The line before the command, when the toolchain needs installing first (§4: Python without uv). */
function installLine(config: ProjectConfig): string | undefined {
	return toolchainOf(config) === "pip" ? PIP_INSTALL_LINE : undefined;
}

/** graph-bench-connect#D5: each problem and what to change. */
function problems(config: ProjectConfig): string[] {
	if (config.unreadable)
		return [`${config.configFile} ${config.unreadable}: fix the file`];
	const found: string[] = [];
	if (config.graphs.length === 0)
		found.push(
			`${config.configFile} names no graph: add "graphs": { "<id>": "./path/file:export" }`,
		);
	for (const graph of config.graphs) {
		if (!COMMAND_SAFE_GRAPH_ID.test(graph.id))
			found.push(
				`graph id "${graph.id}" holds a character gbench can't carry: rename it with letters, digits, _ . - only`,
			);
		const file = join(config.folder, graph.file);
		if (!existsSync(file)) {
			found.push(
				`${graph.id}: ${graph.file} not found from ${config.folder}: fix its path in ${CONFIG_FILE}`,
			);
			continue;
		}
		if (!graph.exportName)
			found.push(
				`${graph.id}: "${graph.file}" names no export: write it "${graph.file}:<export>"`,
			);
		else if (!readFileSync(file, "utf8").includes(graph.exportName))
			found.push(
				`${graph.id}: ${graph.file} never names ${graph.exportName}: export it there, or fix the name after ":"`,
			);
	}
	if (
		config.language === "python" &&
		!(Array.isArray(config.dependencies) && config.dependencies.length > 0)
	)
		found.push(
			`${CONFIG_FILE} has no "dependencies": add "dependencies": ["."] so the server installs your project`,
		);
	return found;
}

export const Project = { find, startCommand, installLine, problems };
