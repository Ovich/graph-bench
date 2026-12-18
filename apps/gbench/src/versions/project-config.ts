// `gbench.json` (node-replay#D1, #D18): how a version is installed, served and given the files git does not hold, and
// what a graph's replay requires; every key optional. The nearest one walking up from the project's folder to the
// repository's root; none at all is the simple case: no install, the dev command for the project's language, the env
// file `langgraph.json` names copied when the main checkout holds it, nothing required.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
	langGraphDevCommand,
	languageOfLangGraphJson,
} from "../lib/langgraph-dev-command";
import { VersionRefused } from "./version-refused";

export interface ProjectConfig {
	versions: {
		/** Run once per lockfile in a version's folder; none: nothing installed. */
		install?: string;
		/** Holds `{port}`; none: the dev command for the project's language. */
		serve?: string;
		/** Files or folders of the main checkout, relative, copied byte for byte into a version's folder. */
		copy?: string[];
	};
	replay?: Record<string, { requires?: string[] }>;
}

/** The config and the folder it speaks for: what a version serves, relative to the repository's root. */
export interface ProjectPlace {
	config: ProjectConfig;
	/** The folder of the main checkout holding gbench.json, else langgraph.json, else the project's own. */
	folder: string;
	/** The gbench.json read; none when the project has none. */
	file?: string;
}

export const PROJECT_CONFIG_FILE = "gbench.json";
const LANGGRAPH_FILE = "langgraph.json";

const EXAMPLE_LINE =
	'{ "versions": { "install": "<cmd>", "serve": "<cmd with {port}>", "copy": [".env"] } } (every key optional)';

/** The nearest folder from `from` up to the repository's root holding `file`. */
function nearestHolding(from: string, file: string): string | undefined {
	let folder = resolve(from);
	for (;;) {
		if (existsSync(join(folder, file))) return folder;
		const parent = dirname(folder);
		if (existsSync(join(folder, ".git")) || parent === folder) return undefined;
		folder = parent;
	}
}

/** The project's place: its gbench.json read, or the defaults where it has none. */
export function projectPlaceOf(projectFolder: string): ProjectPlace {
	const configFolder = nearestHolding(projectFolder, PROJECT_CONFIG_FILE);
	if (!configFolder)
		return {
			config: { versions: {} },
			folder:
				nearestHolding(projectFolder, LANGGRAPH_FILE) ?? resolve(projectFolder),
		};
	const file = join(configFolder, PROJECT_CONFIG_FILE);
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(file, "utf8"));
	} catch (error) {
		throw new VersionRefused(
			`${file} is not JSON: ${(error as Error).message}`,
			[`fix ${file}: ${EXAMPLE_LINE}`],
		);
	}
	return { config: configOf(parsed, file), folder: configFolder, file };
}

function langGraphFieldsOf(
	folder: string,
): Record<string, unknown> | undefined {
	try {
		const parsed = JSON.parse(
			readFileSync(join(folder, LANGGRAPH_FILE), "utf8"),
		);
		return typeof parsed === "object" && parsed !== null ? parsed : undefined;
	} catch {
		return undefined;
	}
}

/** The command that serves a version's folder: gbench.json's, else the dev command its `langgraph.json` calls for. */
export function serveCommandOf(config: ProjectConfig, folder: string): string {
	if (config.versions.serve) return config.versions.serve;
	const fields = langGraphFieldsOf(folder);
	if (!fields)
		throw new VersionRefused(
			`no ${LANGGRAPH_FILE} in ${folder} and no versions.serve: nothing says how its graphs are served`,
			[`write ${join(folder, PROJECT_CONFIG_FILE)}: ${EXAMPLE_LINE}`],
		);
	return langGraphDevCommand(languageOfLangGraphJson(fields), folder, "{port}");
}

/** What is copied in: gbench.json's list, else the env file `langgraph.json` names when the main checkout holds it. */
export function copyPathsOf(
	config: ProjectConfig,
	mainFolder: string,
): string[] {
	if (config.versions.copy) return config.versions.copy;
	const env = langGraphFieldsOf(mainFolder)?.env;
	return typeof env === "string" && existsSync(join(mainFolder, env))
		? [env]
		: [];
}

function configOf(parsed: unknown, path: string): ProjectConfig {
	const config = (parsed ?? {}) as Record<string, unknown>;
	// node-replay#D1: the key is plural; the singular is refused, never read
	if ("version" in config)
		throw new VersionRefused(`${path} names "version": the key is "versions"`, [
			`rename "version" to "versions" in ${path}`,
		]);
	const versions = (config.versions ?? {}) as Record<string, unknown>;
	const { install, serve, copy } = versions;
	if (
		serve !== undefined &&
		!(typeof serve === "string" && serve.includes("{port}"))
	)
		throw new VersionRefused(
			`${path}: versions.serve is a command holding {port}`,
			[`fix ${path}: ${EXAMPLE_LINE}`],
		);
	if (install !== undefined && typeof install !== "string")
		throw new VersionRefused(`${path}: versions.install is a command`, [
			`fix ${path}: ${EXAMPLE_LINE}`,
		]);
	if (
		copy !== undefined &&
		!(Array.isArray(copy) && copy.every((each) => typeof each === "string"))
	)
		throw new VersionRefused(`${path}: versions.copy is a list of paths`, [
			`fix ${path}: ${EXAMPLE_LINE}`,
		]);
	return {
		versions: {
			...(serve === undefined ? {} : { serve: serve as string }),
			...(install === undefined ? {} : { install }),
			...(copy === undefined ? {} : { copy: copy as string[] }),
		},
		...(config.replay === undefined
			? {}
			: { replay: config.replay as ProjectConfig["replay"] }),
	};
}
