// project (graph-bench-connect#D1): the human's LangGraph project as its `langgraph.json` says it: found from a
// folder, the command that serves it, what in it would keep it from serving. Files only: starts nothing (D7),
// writes nothing (D6), never throws.
import { existsSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { pythonStoreGapOf } from "@graph-bench/contracts";
import { COMMAND_SAFE_GRAPH_ID, quotedWord } from "../lib/command-lines";
import { langGraphConfigsBelow } from "../lib/langgraph-configs";
import {
	graphFileOf,
	languageOfGraphFile,
	languageOfLangGraphJson,
	needsLangGraphCli,
	type ProjectLanguage,
} from "../lib/langgraph-dev-command";
import { checkoutOf } from "../lib/repository";
import { packagesInstallLineOf, projectServeCommand } from "./serve-command";

interface ProjectGraph {
	id: string;
	file: string;
	exportName: string;
	language: ProjectLanguage;
}

/** The project's `langgraph.json`, as read: its graphs, language, dependencies and env. */
export interface LangGraphJson {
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

/** graph-bench-connect#D4: the person's own dev server's port. */
export const START_PORT = 2024;
const PIP_INSTALL_LINE = `pip install "langgraph-cli[inmem]"`;

/** `"./src/graph.py:graph"` → its file and export; the language from the extension. */
function graphOf(id: string, spec: unknown): ProjectGraph | undefined {
	if (typeof spec !== "string") return undefined;
	const file = graphFileOf(spec);
	const exportName = file === spec ? "" : spec.slice(file.length + 1);
	return { id, file, exportName, language: languageOfGraphFile(file) };
}

function read(configFile: string): LangGraphJson {
	const folder = dirname(configFile);
	const unreadable = (why: string): LangGraphJson => ({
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
	const language = languageOfLangGraphJson(fields);
	return {
		configFile,
		folder,
		language,
		graphs,
		dependencies: fields.dependencies,
		env: fields.env,
	};
}

interface FindHints {
	/** The folder the command runs in: the server it is in, or above it, comes first. */
	from?: string;
	/** The graphs of the checkout's attached server: which of several it is. */
	served?: readonly string[];
}

/**
 * The project's server: `langgraph.json` where the command runs or above it up to the git root, then the project's
 * folder's, else the one below it that declares what is served, else the only one below it.
 */
function find(
	folder: string,
	{ from = folder, served = [] }: FindHints = {},
): LangGraphJson | null {
	const above = nearestAbove(from) ?? nearestAbove(folder);
	if (above) return read(above);
	const below = langGraphConfigsBelow(resolve(folder)).map(read);
	if (below.length === 1) return below[0] as LangGraphJson;
	const serving = below.filter((config) =>
		config.graphs.some((graph) => served.includes(graph.id)),
	);
	return serving.length === 1 ? (serving[0] as LangGraphJson) : null;
}

function nearestAbove(from: string): string | undefined {
	return foldersUp(from)
		.map((folder) => join(folder, CONFIG_FILE))
		.find((candidate) => existsSync(candidate));
}

/** The servers' folders below the project's, when none is its own and several could be meant. */
const several = (folder: string): string[] => {
	const below = find(folder) ? [] : langGraphConfigsBelow(resolve(folder));
	return below.map((file) => relative(resolve(folder), dirname(file)));
};

/** app-project#1261: no `langgraph.json` at all, an application that runs its graphs in its own process. */
const isApp = (folder: string): boolean =>
	!find(folder) && several(folder).length === 0;

/** The project a folder opens (node-replay T14): why it was chosen, for the one line said when it is not the folder. */
export interface OpenedProject {
	folder: string;
	/** Why: `its server, one of the repository's`, `its repository`, `nearest langgraph.json`, `a bench started here`. */
	why: string;
	/** In no repository and no project: nothing to open. */
	isOutside?: true;
}

/** The folders from `from` up to its git root (or the drive's root), nearest first. */
function foldersUp(from: string): string[] {
	const found: string[] = [];
	for (let folder = resolve(from); ; ) {
		found.push(folder);
		const parent = dirname(folder);
		if (existsSync(join(folder, ".git")) || parent === folder) return found;
		folder = parent;
	}
}

/**
 * One project a repository (T15), whichever of its folders or checkouts the command runs in: its checkout's root, else,
 * in a repository of several servers, the served one's folder. Where a `gbench.json` sits never changes it (T68): the
 * file is read walking up from the server's folder. Outside a repository: the nearest `langgraph.json`'s folder, else
 * the folder itself, never one above it; none in the home, the temp folder or a drive's root.
 */
function opened(
	from: string,
	wasStartedIn: (folder: string) => boolean,
): OpenedProject {
	const root = checkoutOf(from)?.root;
	const served = root ? find(root, { from })?.folder : undefined;
	// a repository of several servers: each its own project, never one of them chosen for another
	if (root && served && langGraphConfigsBelow(root).length > 1)
		return { folder: served, why: "its server, one of the repository's" };
	if (root) return { folder: root, why: "its repository" };
	const above = nearestAbove(from);
	if (above) return { folder: dirname(above), why: "nearest langgraph.json" };
	const here = resolve(from);
	if (wasStartedIn(here)) return { folder: here, why: "a bench started here" };
	// a folder nobody keeps a project in: the home, the temp folder, a drive's root; any other is one from now on
	return [homedir(), tmpdir(), dirname(here) === here ? here : ""].some(
		(each) => each && relative(each, here) === "",
	)
		? { folder: here, why: "no project here", isOutside: true }
		: { folder: here, why: "this folder" };
}

/**
 * T68b: the root of `folder`'s repository when its gbench.json made it, before each of its several servers was its own
 * project (T68), the one project of them all: its home is kept as it is, the earlier records of every server; none otherwise.
 */
function sharedRootOf(folder: string): string | undefined {
	const root = checkoutOf(folder)?.root;
	return root &&
		existsSync(join(root, "gbench.json")) &&
		langGraphConfigsBelow(root).length > 1
		? root
		: undefined;
}

/**
 * T68c: at a folder of several servers none of which holds it (a repository's root), no project opens: the refusal, and
 * the command `line` again from each server's folder, reached from `from` where the agent is; none where one serves.
 */
function fromEachServer(
	folder: string,
	from: string,
	line: string,
): { refused: string; next: string[] } | undefined {
	const servers = several(folder).map((server) => server.replaceAll("\\", "/"));
	if (servers.length < 2) return undefined;
	const last = servers.pop();
	return {
		refused: `this repository serves graphs from ${servers.join(", ")} and ${last}: run gbench from one of them`,
		next: [...servers, last as string].map((server) => {
			const path = relative(resolve(from), join(folder, server));
			const cd = quotedWord(path.replaceAll("\\", "/") || ".");
			// sh, PowerShell 7 and 5.1 alike, as startCommand's `cd '<folder>'; `
			return cd ? `cd ${cd}; ${line}` : `hint: cd ${server} and run ${line}`;
		}),
	};
}

/** graph-bench-connect#D4: runnable from `from`, as the project serves itself (T12); `cd '<folder>'; ` first when it runs elsewhere. */
function startCommand(
	config: LangGraphJson,
	from: string,
	port = START_PORT,
): string {
	const { folder, command } = projectServeCommand(
		config.folder,
		config.language,
		port,
	);
	const away = relative(resolve(from), folder) !== "";
	const cd = away ? `cd ${quotedWord(folder) ?? `'${folder}'`}; ` : "";
	return `${cd}${command}`;
}

/** The line before the command, when the toolchain needs installing first (§4: Python without uv; C3 #4: JS packages). */
function installLine(config: LangGraphJson): string | undefined {
	if (config.language === "js") return packagesInstallLineOf(config.folder);
	return needsLangGraphCli(config.language, config.folder)
		? PIP_INSTALL_LINE
		: undefined;
}

/** `src.dev.agent`: a Python graph named by its module, as LangGraph Python imports it, never a path (c1v1-5). */
const PYTHON_MODULE = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/;
const isPythonModule = (config: LangGraphJson, spec: string): boolean =>
	config.language === "python" && PYTHON_MODULE.test(spec);

/**
 * The file a graph's spec names: a path from the config's folder; a Python module (c1v1-5) as its import finds it,
 * `<module path>.py` or its package's `__init__.py`, under the config's folder or one of its local "dependencies".
 */
function graphSourceOf(
	config: LangGraphJson,
	spec: string,
): string | undefined {
	if (!isPythonModule(config, spec)) {
		const file = join(config.folder, spec);
		return existsSync(file) ? file : undefined;
	}
	const dependencies = Array.isArray(config.dependencies)
		? config.dependencies.filter(
				(each): each is string => typeof each === "string",
			)
		: [];
	const roots = [
		config.folder,
		...dependencies.map((each) => resolve(config.folder, each)),
	];
	const parts = spec.split(".");
	return roots
		.flatMap((root) => [
			`${join(root, ...parts)}.py`,
			join(root, ...parts, "__init__.py"),
		])
		.find((candidate) => existsSync(candidate));
}

/** graph-bench-connect#D5: each problem and what to change. */
function problems(config: LangGraphJson): string[] {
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
		const file = graphSourceOf(config, graph.file);
		if (!file) {
			found.push(
				isPythonModule(config, graph.file)
					? `${graph.id}: module ${graph.file} not found under ${config.folder} nor its "dependencies": fix its module path in ${CONFIG_FILE}`
					: `${graph.id}: ${graph.file} not found from ${config.folder}: fix its path in ${CONFIG_FILE}`,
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

/** V4-1: why a graph's runs keep no store calls when the project serves it from a Python file (T124), in the one wording
 * of show --store, the page's Store tool, record and doctor; undefined for a Node graph. */
function storeGapOf(folder: string, graphId: string): string | undefined {
	const language = find(folder, { served: [graphId] })?.graphs.find(
		(graph) => graph.id === graphId,
	)?.language;
	return language === "python" ? pythonStoreGapOf([graphId]) : undefined;
}

export const Project = {
	find,
	several,
	isApp,
	startCommand,
	installLine,
	problems,
	opened,
	sharedRootOf,
	fromEachServer,
	/** V4-1: why a Python graph's runs keep no store calls; undefined for a Node graph. */
	storeGapOf,
};
