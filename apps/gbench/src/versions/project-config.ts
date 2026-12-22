// `gbench.json` (node-replay#D1, #D18): how a version is installed, served and given the files git does not hold, and
// what a graph's replay requires; every key optional. The nearest one walking up from the project's folder to the
// repository's root; none at all is the simple case: its lockfile's install, the dev command for its language, the env
// file `langgraph.json` names copied when the main checkout holds it, nothing required.

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";
import type {
	CaptureHookSettings,
	ProjectSettings,
} from "@graph-bench/contracts";
import { jsonFaultLine } from "../lib/json-fault-line";
import { langGraphConfigsBelow } from "../lib/langgraph-configs";
import {
	langGraphDevCommand,
	languageOfLangGraphJson,
	type ProjectLanguage,
	withoutReload,
} from "../lib/langgraph-dev-command";
import { VersionRefused } from "./version-refused";

/** The store capture's keys (store-capture §4, §5): `dataVersion`, `store.seed`, `tags`. */
export interface ProjectConfig extends ProjectSettings {
	versions: {
		/** Run each time another commit is put in the bench's copy; none: what its lockfile says (`packages.ts`). */
		install?: string;
		/** Holds `{port}`; none: the dev command for the project's language. */
		serve?: string;
		/** Files or folders of the main checkout, relative, copied byte for byte into a version's folder. */
		copy?: string[];
	};
	replay?: Record<string, { requires?: string[] }>;
	/** `replay."at once"`: replays in flight at most, the account's rate limit being the organization's (T45). */
	replayAtOnce?: number;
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
/** What the capture hook reads in its folder (store-capture §5). */
export const HOOK_SETTINGS_FILE = "hook.json";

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
	const text = readFileSync(file, "utf8");
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		const line = jsonFaultLine(text);
		throw new VersionRefused(
			`${file} is not JSON at line ${line}: ${(error as Error).message}`,
			[`fix line ${line} of ${file}: ${EXAMPLE_LINE}`],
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

/**
 * The command that serves a version's folder: gbench.json's, else the dev command its `langgraph.json` calls for;
 * a LangGraph `dev` in it always without its file watcher.
 */
export function serveCommandOf(config: ProjectConfig, folder: string): string {
	if (config.versions.serve) return withoutReload(config.versions.serve);
	const served = servedFolderOf(folder).path;
	const fields = langGraphFieldsOf(join(folder, served));
	if (!fields)
		throw new VersionRefused(
			`no ${LANGGRAPH_FILE} in ${folder}, nor only one below it, and no versions.serve: nothing says how its graphs are served`,
			[`write ${join(folder, PROJECT_CONFIG_FILE)}: ${EXAMPLE_LINE}`],
		);
	const command = langGraphDevCommand(
		languageOfLangGraphJson(fields),
		join(folder, served),
		"{port}",
	);
	return served ? `cd "${served}" && ${command}` : command;
}

/**
 * Where `langgraph.json` is, relative to the config's folder, with `/`: there, or in the only folder below that holds
 * one; and its graphs' language, none where no file says it.
 */
export function servedFolderOf(folder: string): {
	path: string;
	language: ProjectLanguage | undefined;
} {
	const below = existsSync(join(folder, LANGGRAPH_FILE))
		? []
		: langGraphConfigsBelow(folder);
	const path =
		below.length === 1
			? relative(folder, dirname(below[0] as string)).replaceAll("\\", "/")
			: "";
	const fields = langGraphFieldsOf(join(folder, path));
	return { path, language: fields && languageOfLangGraphJson(fields) };
}

/** The graph ids served from the project's place, its gbench.json left unread: said even where that file is refused. */
export const servedGraphIdsOf = (projectFolder: string): string[] =>
	servedGraphsOf(
		nearestHolding(projectFolder, PROJECT_CONFIG_FILE) ??
			nearestHolding(projectFolder, LANGGRAPH_FILE) ??
			resolve(projectFolder),
	);

/** The graph ids the project's `langgraph.json` serves (store-capture §3): what makes an invocation an entry. */
function servedGraphsOf(folder: string): string[] {
	const graphs = langGraphFieldsOf(
		join(folder, servedFolderOf(folder).path),
	)?.graphs;
	return typeof graphs === "object" && graphs !== null
		? Object.keys(graphs)
		: [];
}

/**
 * The env file `langgraph.json` gives the server of the project at `folder`, as text: its file, or its `env` object's
 * `NODE_OPTIONS` as a line; none where it gives neither. What a version server's `NODE_OPTIONS` is merged with
 * (store-capture §5).
 */
export function envFileOf(folder: string): ServedEnvFile | undefined {
	const served = join(folder, servedFolderOf(folder).path);
	const env = langGraphFieldsOf(served)?.env;
	if (typeof env === "string")
		try {
			const file = join(served, env);
			return { text: readFileSync(file, "utf8"), file, folder: served };
		} catch {
			return undefined;
		}
	const options = (env as { NODE_OPTIONS?: unknown } | undefined)?.NODE_OPTIONS;
	return typeof options === "string"
		? {
				text: `NODE_OPTIONS=${options}`,
				file: join(served, LANGGRAPH_FILE),
				folder: served,
			}
		: undefined;
}

/** A server's env file: its text, where it is (langgraph.json for its `env` object), and the langgraph.json folder. */
interface ServedEnvFile {
	text: string;
	file: string;
	folder: string;
}

/** `hook.json` in a capture folder, from the project in these checkouts, when it is missing or says something old: the
 * graphs any of them serves (T15b), the rest the first's (the intake reads each entry's dataVersion from its own); a
 * gbench.json refused takes away the one written before, so the hook goes idle as said: why, for the brief to say. */
export function writeHookSettings(
	captureFolder: string,
	projectFolders: readonly [string, ...string[]],
): string | undefined {
	const file = join(captureFolder, HOOK_SETTINGS_FILE);
	let settings: string;
	try {
		const [first, ...others] = projectFolders.map(hookSettingsOf) as [
			CaptureHookSettings,
			...CaptureHookSettings[],
		];
		const servedGraphs = [
			...new Set([first, ...others].flatMap((each) => each.servedGraphs)),
		];
		settings = `${JSON.stringify({ ...first, servedGraphs })}\n`;
	} catch (error) {
		rmSync(file, { force: true });
		return `hook.json not written: ${(error as Error).message}`;
	}
	if (existsSync(file) && readFileSync(file, "utf8") === settings) return;
	try {
		writeFileSync(file, settings);
	} catch (error) {
		return `hook.json not written: ${(error as Error).message}`;
	}
}

/** What the hook reads in a capture folder (`hook.json`, store-capture §5): a folder's served ids and its gbench.json. */
export function hookSettingsOf(folder: string): CaptureHookSettings {
	const place = projectPlaceOf(folder);
	const { dataVersion, store } = place.config;
	return {
		servedGraphs: servedGraphsOf(place.folder),
		...(store?.seed ? { seed: store.seed } : {}),
		...(dataVersion === undefined ? {} : { dataVersion }),
	};
}

/** What is copied in: gbench.json's list, else the env file `langgraph.json` names when the main checkout holds it. */
export function copyPathsOf(
	config: ProjectConfig,
	mainFolder: string,
): string[] {
	if (config.versions.copy) return config.versions.copy;
	const served = servedFolderOf(mainFolder).path;
	const env = langGraphFieldsOf(join(mainFolder, served))?.env;
	if (typeof env !== "string") return [];
	const path = posix.join(served, env);
	return existsSync(join(mainFolder, path)) ? [path] : [];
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
	const { dataVersion, store, tags } = config;
	if (dataVersion !== undefined && typeof dataVersion !== "string")
		throw new VersionRefused(`${path}: dataVersion is a string`, [
			`fix ${path}: { "dataVersion": "1" }`,
		]);
	const seed = (store as { seed?: unknown } | undefined)?.seed;
	if (
		seed !== undefined &&
		!(
			Array.isArray(seed) &&
			seed.every(
				(prefix) =>
					Array.isArray(prefix) &&
					prefix.every((part) => typeof part === "string"),
			)
		)
	)
		throw new VersionRefused(
			`${path}: store.seed is a list of namespaces, each a list of strings`,
			[`fix ${path}: { "store": { "seed": [["documents", "{userId}"]] } }`],
		);
	if (tags !== undefined && typeof tags !== "string")
		throw new VersionRefused(`${path}: tags is the path of a program`, [
			`fix ${path}: { "tags": "./case-tags.mjs" }`,
		]);
	const { "at once": atOnce, ...replay } = (config.replay ?? {}) as Record<
		string,
		unknown
	>;
	if (
		atOnce !== undefined &&
		!(Number.isInteger(atOnce) && Number(atOnce) >= 1)
	)
		throw new VersionRefused(
			`${path}: replay."at once" is how many replays are sent at once, 1 or more`,
			[`fix ${path}: { "replay": { "at once": 2 } }`],
		);
	return {
		...(dataVersion === undefined ? {} : { dataVersion }),
		...(seed === undefined ? {} : { store: { seed: seed as string[][] } }),
		...(tags === undefined ? {} : { tags }),
		versions: {
			...(serve === undefined ? {} : { serve: serve as string }),
			...(install === undefined ? {} : { install }),
			...(copy === undefined ? {} : { copy: copy as string[] }),
		},
		...(config.replay === undefined
			? {}
			: { replay: replay as ProjectConfig["replay"] }),
		...(atOnce === undefined ? {} : { replayAtOnce: atOnce as number }),
	};
}
