// `gbench.json` (node-replay#D1, #D18), the project's one settings file, a section a subject: how a version is installed, served and given the files git does not hold, and
// what a graph's replay requires; every key optional. The nearest one walking up from the project's folder to the
// repository's root; none at all is the simple case: its lockfile's install, the dev command for its language, the env
// file `langgraph.json` names copied when the main checkout holds it, nothing required.

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type {
	CaptureHookSettings,
	ProjectSettings,
} from "@graph-bench/contracts";
import { jsonFaultLine } from "../lib/json-fault-line";
import {
	envFileOf,
	langGraphConfigsBelow,
	type ServerEnvFile,
} from "../lib/langgraph-configs";
import {
	langGraphDevCommand,
	languageOfLangGraphJson,
	type ProjectLanguage,
	withoutReload,
} from "../lib/langgraph-dev-command";
import { VersionRefused } from "./version-refused";

/** `gbench.json`, as read; the store capture's keys (store-capture §4, §5): `store.seed`, `tags`. */
export interface GbenchJson extends ProjectSettings {
	versions: {
		/** Run each time another commit is put in the bench's copy; absent: what its lockfile says (`packages.ts`);
		 * `"none"` (or `false`): no install at all (V1-54). */
		install?: string;
		/** Holds `{port}`; none: the dev command for the project's language. */
		serve?: string;
		/** Files or folders of the main checkout, relative, copied byte for byte into a version's folder. */
		copy?: string[];
		/** `"minutes at most"`: an install, then a server's start, each. */
		minutesAtMost?: number;
	};
	replay?: Record<string, { requires?: string[] }>;
	/** `replay."at once"`: replays in flight at most, the account's rate limit being the organization's (T45); sent 4 at first under it (T148). */
	replayAtOnce?: number;
	/** `replay."minutes at most"`: one replay, from its start. */
	replayMinutesAtMost?: number;
	/** `capture."keep days"`: how long captured calls of no kept run stay. */
	captureKeepDays?: number;
	/** `budget."dollars a day"`: what paid sends may cost from one midnight to the next. */
	dollarsADay?: number;
	/** `lab`: what the app's env file calls the key and the base URL a call lab's Run sends with; names, never values. */
	lab?: { key?: string; baseUrl?: string };
	/** `judges.command`: the agent that is the judging panel, its instructions on its standard input; absent: Claude Code. */
	judgesCommand?: string;
	/** `prices`: a model's, $ per million tokens, over the bench's own table. */
	prices?: Record<string, PriceRow>;
}

/** $ per million tokens. */
export interface PriceColumns {
	input: number;
	output: number;
	cache_read: number;
	write_5m: number;
	write_1h: number;
}

export interface PriceRow extends PriceColumns {
	cache_min_tokens?: number;
	tier2?: PriceColumns & { over: number };
}

/** The config and the folder it speaks for: what a version serves, relative to the repository's root. */
interface ProjectPlace {
	config: GbenchJson;
	/** The folder of the main checkout holding gbench.json, else langgraph.json, else the project's own. */
	folder: string;
	/** The gbench.json read; none when the project has none. */
	file?: string;
}

export const PROJECT_CONFIG_FILE = "gbench.json";
/** Its sections, in the order the guide has them. */
const SECTIONS = [
	"budget",
	"versions",
	"replay",
	"judges",
	"prices",
	"capture",
	"lab",
	"store",
	"tags",
];
const LANGGRAPH_FILE = "langgraph.json";
/** What the capture hook reads in its folder (store-capture §5). */
export const HOOK_SETTINGS_FILE = "hook.json";

const EXAMPLE_LINE =
	'{ "versions": { "install": "<cmd>" or "none", "serve": "<cmd with {port}>", "copy": [".env"] } } (every key optional)';

/** `versions.install` saying a version installs nothing (V1-54). */
export const NO_INSTALL = "none";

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

/**
 * The folder holding the project's gbench.json (T68): the nearest from its server's folder (`langgraph.json` there or
 * above, else the only one below) up to the repository's root; none when it has none.
 */
function configFolderOf(projectFolder: string): string | undefined {
	return nearestHolding(serverFolderOf(projectFolder), PROJECT_CONFIG_FILE);
}

/** The folder the project's graphs are served from: `langgraph.json`'s, there or above, else the only one below. */
const serverFolderOf = (projectFolder: string): string =>
	nearestHolding(projectFolder, LANGGRAPH_FILE) ??
	join(resolve(projectFolder), servedFolderOf(projectFolder).path);

/** The project's gbench.json, or where it would stand. */
export const settingsFileOf = (projectFolder: string): string =>
	join(benchFilesFolderOf(projectFolder), PROJECT_CONFIG_FILE);

const DOLLARS_A_DAY = "dollars a day";

/**
 * Writes the daily budget in the project's gbench.json, the rest of the file as it stands, and gives its path; made where
 * there is none. Refused where the file is no JSON.
 */
export function writeDollarsADay(
	projectFolder: string,
	dollars: number,
): string {
	const { file } = projectPlaceOf(projectFolder);
	const path = file ?? settingsFileOf(projectFolder);
	const text = file ? readFileSync(file, "utf8") : "{}\n";
	const wanted = JSON.parse(text);
	wanted.budget = { ...wanted.budget, [DOLLARS_A_DAY]: dollars };
	const section = `"budget": { "${DOLLARS_A_DAY}": ${dollars} }`;
	const isEmpty = /^\s*\{\s*\}\s*$/.test(text);
	const edited = isEmpty
		? `{\n  ${section}\n}\n`
		: "budget" in JSON.parse(text)
			? text.replace(
					new RegExp(`("${DOLLARS_A_DAY}"\\s*:\\s*)[-+.\\deE]+`),
					(_, before: string) => before + dollars,
				)
			: text.replace(
					/\{(\s*)/,
					(_, gap: string) => `{${gap}${section},${gap || " "}`,
				);
	// by its words where that says what is wanted, else written anew
	const isAsWanted = isSameJson(edited, wanted);
	writeFileSync(
		path,
		isAsWanted ? edited : `${JSON.stringify(wanted, null, 2)}\n`,
	);
	return path;
}

function isSameJson(text: string, wanted: unknown): boolean {
	try {
		return isDeepStrictEqual(JSON.parse(text), wanted);
	} catch {
		return false;
	}
}

/** doctor's line: the settings file and what it says, a name the bench doesn't know told, or that there is none. */
export function settingsLineOf(projectFolder: string): string {
	const file = settingsFileOf(projectFolder);
	try {
		if (!projectPlaceOf(projectFolder).file)
			return `settings: every one at its default; to change one: ${file}`;
		const named = Object.keys(JSON.parse(readFileSync(file, "utf8")) ?? {});
		const known = SECTIONS.filter((each) => named.includes(each));
		const unknown = named.filter(
			(each) => !SECTIONS.includes(each) && each !== "$schema",
		);
		return [
			`settings: ${file}: ${known.join(", ") || "nothing set"}`,
			...(unknown.length
				? [
						`not read: ${unknown.join(", ")} (its sections are ${SECTIONS.join(", ")})`,
					]
				: []),
		].join("; ");
	} catch (error) {
		return `settings: ${(error as Error).message}`;
	}
}

/** Where the bench writes the project's own files (an experiment's draft, T85): beside its gbench.json, else its langgraph.json. */
export const benchFilesFolderOf = (projectFolder: string): string =>
	configFolderOf(projectFolder) ?? serverFolderOf(projectFolder);

/** A file among the bench's own (benchFilesFolderOf), named from the project's folder with forward slashes: the records' name for it. */
export const benchFileOf = (
	projectFolder: string,
	...parts: string[]
): string =>
	relative(
		projectFolder,
		join(benchFilesFolderOf(projectFolder), ...parts),
	).replaceAll("\\", "/");

/** The project's place: its gbench.json read, or the defaults where it has none. */
export function projectPlaceOf(projectFolder: string): ProjectPlace {
	const configFolder = configFolderOf(projectFolder);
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
export function serveCommandOf(config: GbenchJson, folder: string): string {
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
		configFolderOf(projectFolder) ??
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

/** The env file the served `langgraph.json` of the project at `folder` gives its server (store-capture §5). */
export function servedEnvFileOf(folder: string): ServerEnvFile {
	const served = join(folder, servedFolderOf(folder).path);
	return envFileOf({ folder: served, env: langGraphFieldsOf(served)?.env });
}

/** The env file the served `langgraph.json` of the project at `folder` names, relative to it, while it is not there. */
export function envFileLacking(folder: string): string | undefined {
	const served = servedFolderOf(folder).path;
	const env = langGraphFieldsOf(join(folder, served))?.env;
	return typeof env === "string" && !existsSync(resolve(folder, served, env))
		? posix.join(served, env)
		: undefined;
}

/** `hook.json` in a capture folder, from the project in these checkouts, when it is missing or says something old: the
 * graphs any of them serves (T15b), the seed the first's; a gbench.json refused takes away the
 * one written before, so the hook goes idle as said: why, for the brief to say. A version's server takes `benchSetup`, the
 * seed read from the caller's checkout, in place of its own (T69). */
export function writeHookSettings(
	captureFolder: string,
	projectFolders: readonly [string, ...string[]],
	benchSetup?: Omit<CaptureHookSettings, "servedGraphs">,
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
		settings = `${JSON.stringify({ ...(benchSetup ?? first), servedGraphs })}\n`;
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
	const { store, captureKeepDays } = place.config;
	return {
		servedGraphs: servedGraphsOf(place.folder),
		...(store?.seed ? { seed: store.seed } : {}),
		...(captureKeepDays === undefined ? {} : { keepDays: captureKeepDays }),
	};
}

/** What is copied in: gbench.json's list, else the env file `langgraph.json` names when the main checkout holds it. */
export function copyPathsOf(config: GbenchJson, mainFolder: string): string[] {
	if (config.versions.copy) return config.versions.copy;
	const served = servedFolderOf(mainFolder).path;
	const env = langGraphFieldsOf(join(mainFolder, served))?.env;
	if (typeof env !== "string") return [];
	const path = posix.join(served, env);
	return existsSync(join(mainFolder, path)) ? [path] : [];
}

const PRICE_COLUMNS: (keyof PriceColumns)[] = [
	"input",
	"output",
	"cache_read",
	"write_5m",
	"write_1h",
];

export const isPriced = (value: unknown): value is PriceRow =>
	typeof value === "object" &&
	value !== null &&
	PRICE_COLUMNS.every((column) => {
		const price = (value as Record<string, unknown>)[column];
		return typeof price === "number" && price > 0;
	});

const isVariableName = (name: unknown): boolean =>
	typeof name === "string" && /^[A-Za-z_]\w*$/.test(name);

function configOf(parsed: unknown, path: string): GbenchJson {
	const config = (parsed ?? {}) as Record<string, unknown>;
	// node-replay#D1: the key is plural; the singular is refused, never read
	if ("version" in config)
		throw new VersionRefused(`${path} names "version": the key is "versions"`, [
			`rename "version" to "versions" in ${path}`,
		]);
	const versions = (config.versions ?? {}) as Record<string, unknown>;
	const { install, serve, copy, "minutes at most": minutes } = versions;
	if (
		serve !== undefined &&
		!(typeof serve === "string" && serve.includes("{port}"))
	)
		throw new VersionRefused(
			`${path}: versions.serve is a command holding {port}`,
			[`fix ${path}: ${EXAMPLE_LINE}`],
		);
	if (install !== undefined && install !== false && typeof install !== "string")
		throw new VersionRefused(
			`${path}: versions.install is a command, or "none" to install nothing`,
			[`fix ${path}: ${EXAMPLE_LINE}`],
		);
	if (
		copy !== undefined &&
		!(Array.isArray(copy) && copy.every((each) => typeof each === "string"))
	)
		throw new VersionRefused(`${path}: versions.copy is a list of paths`, [
			`fix ${path}: ${EXAMPLE_LINE}`,
		]);
	const { store, tags } = config;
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
	// T113: [] is every namespace: its walk would take the whole store
	if ((seed as string[][] | undefined)?.some((prefix) => prefix.length === 0))
		throw new VersionRefused(
			`${path}: store.seed: an empty prefix would take the whole store; name a namespace`,
			[`fix ${path}: { "store": { "seed": [["documents", "{userId}"]] } }`],
		);
	if (tags !== undefined && typeof tags !== "string")
		throw new VersionRefused(`${path}: tags is the path of a program`, [
			`fix ${path}: { "tags": "./case-tags.mjs" }`,
		]);
	const prices = (config.prices ?? {}) as Record<string, unknown>;
	const unpriced = Object.keys(prices).find(
		(model) => !isPriced(prices[model]),
	);
	if (unpriced !== undefined)
		throw new VersionRefused(
			`${path}: prices."${unpriced}" needs ${PRICE_COLUMNS.join(", ")}, each a number above 0, in $ per million tokens`,
			[
				`fix ${path}: { "prices": { "<model>": { "input": 1, "output": 5, "cache_read": 0.1, "write_5m": 1.25, "write_1h": 2 } } }`,
			],
		);
	const { command: judgesCommand } = (config.judges ?? {}) as Record<
		string,
		unknown
	>;
	if (
		judgesCommand !== undefined &&
		!(typeof judgesCommand === "string" && judgesCommand.trim())
	)
		throw new VersionRefused(
			`${path}: judges.command is a command that starts an agent, its instructions on its standard input`,
			[`fix ${path}: { "judges": { "command": "codex exec -" } }`],
		);
	const lab = (config.lab ?? {}) as Record<string, unknown>;
	const { key, "base url": baseUrl } = lab;
	// never quoted: a key pasted there by mistake would be printed
	if (
		![key, baseUrl].every((name) => name === undefined || isVariableName(name))
	)
		throw new VersionRefused(
			`${path}: lab.key and lab."base url" are names of variables in the app's env file, never their values`,
			[
				`fix ${path}: { "lab": { "key": "MY_API_KEY", "base url": "MY_BASE_URL" } }`,
			],
		);
	const { "dollars a day": dollarsADay } = (config.budget ?? {}) as Record<
		string,
		unknown
	>;
	if (
		dollarsADay !== undefined &&
		!(
			typeof dollarsADay === "number" &&
			Number.isFinite(dollarsADay) &&
			dollarsADay >= 0
		)
	)
		throw new VersionRefused(
			`${path}: budget."dollars a day" is a number, 0 or more`,
			[`fix ${path}: { "budget": { "dollars a day": 15 } }`],
		);
	const {
		"at once": atOnce,
		"minutes at most": replayMinutes,
		...replay
	} = (config.replay ?? {}) as Record<string, unknown>;
	const { "keep days": keepDays } = (config.capture ?? {}) as Record<
		string,
		unknown
	>;
	for (const [section, key, value, says, example] of [
		[
			"versions",
			"minutes at most",
			minutes,
			"how long an install, then a start, may each take",
			10,
		],
		["replay", "at once", atOnce, "how many replays are sent at once", 2],
		[
			"replay",
			"minutes at most",
			replayMinutes,
			"how long one replay may run",
			10,
		],
		[
			"capture",
			"keep days",
			keepDays,
			"how many days captured calls are kept",
			14,
		],
	] as const)
		if (value !== undefined && !(Number.isInteger(value) && Number(value) >= 1))
			throw new VersionRefused(
				`${path}: ${section}."${key}" is ${says}, a whole number, 1 or more`,
				[`fix ${path}: { "${section}": { "${key}": ${example} } }`],
			);
	return {
		...(seed === undefined ? {} : { store: { seed: seed as string[][] } }),
		...(tags === undefined ? {} : { tags }),
		versions: {
			...(serve === undefined ? {} : { serve: serve as string }),
			// V1-54: false says what "none" does
			...(install === undefined
				? {}
				: { install: install === false ? NO_INSTALL : (install as string) }),
			...(copy === undefined ? {} : { copy: copy as string[] }),
			...(minutes === undefined ? {} : { minutesAtMost: minutes as number }),
		},
		...(config.replay === undefined
			? {}
			: { replay: replay as GbenchJson["replay"] }),
		...(atOnce === undefined ? {} : { replayAtOnce: atOnce as number }),
		...(replayMinutes === undefined
			? {}
			: { replayMinutesAtMost: replayMinutes as number }),
		...(keepDays === undefined ? {} : { captureKeepDays: keepDays as number }),
		...(dollarsADay === undefined
			? {}
			: { dollarsADay: dollarsADay as number }),
		...(judgesCommand === undefined
			? {}
			: { judgesCommand: judgesCommand as string }),
		...(config.prices === undefined
			? {}
			: { prices: prices as Record<string, PriceRow> }),
		...(config.lab === undefined
			? {}
			: {
					lab: {
						...(key === undefined ? {} : { key: key as string }),
						...(baseUrl === undefined ? {} : { baseUrl: baseUrl as string }),
					},
				}),
	};
}
