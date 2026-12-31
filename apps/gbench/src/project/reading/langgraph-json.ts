// The project's `langgraph.json`, found from a folder and read: its graphs, their language, what a Python one keeps no store
// calls for. Files only: nothing started, nothing written.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { pythonStoreGapOf } from "@graph-bench/contracts";
import { langGraphConfigsBelow } from "../../lib/langgraph-configs";
import {
	graphFileOf,
	languageOfGraphFile,
	languageOfLangGraphJson,
	type ProjectLanguage,
} from "../../lib/langgraph-dev-command";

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

export const CONFIG_FILE = "langgraph.json";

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
export function find(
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

export function nearestAbove(from: string): string | undefined {
	return foldersUp(from)
		.map((folder) => join(folder, CONFIG_FILE))
		.find((candidate) => existsSync(candidate));
}

/** The servers' folders below the project's, when none is its own and several could be meant. */
export const several = (folder: string): string[] => {
	const below = find(folder) ? [] : langGraphConfigsBelow(resolve(folder));
	return below.map((file) => relative(resolve(folder), dirname(file)));
};

/** app-project#1261: no `langgraph.json` at all, an application that runs its graphs in its own process. */
export const isApp = (folder: string): boolean =>
	!find(folder) && several(folder).length === 0;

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

/** V4-1: why a graph's runs keep no store calls when the project serves it from a Python file (T124), in the one wording
 * of show --store, the page's Store tool, record and doctor; undefined for a Node graph. */
export function storeGapOf(
	folder: string,
	graphId: string,
): string | undefined {
	const language = find(folder, { served: [graphId] })?.graphs.find(
		(graph) => graph.id === graphId,
	)?.language;
	return language === "python" ? pythonStoreGapOf([graphId]) : undefined;
}
