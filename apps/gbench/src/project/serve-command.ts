// The command that serves the person's project as the project itself says it (T12): gbench.json's `versions.serve`, else
// its package's own script that runs LangGraph's `dev`, else its installed CLI, else npx; always on the port asked (the
// attached URL's), always without the file watcher.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
	langGraphDevCommand,
	withoutReload,
} from "../lib/langgraph-dev-command";
import { projectPlaceOf } from "../versions/reading/project-config";

/** A LangGraph CLI's `dev` in a script. */
const RUNS_LANGGRAPH_DEV =
	/\b(?:langgraphjs|langgraph-cli|langgraph)(?:\.exe)?\s+dev\b/;

type PackageManager = "pnpm" | "yarn" | "bun" | "npm";

const LOCKFILES: [string, PackageManager][] = [
	["pnpm-lock.yaml", "pnpm"],
	["yarn.lock", "yarn"],
	["bun.lock", "bun"],
	["bun.lockb", "bun"],
];

/** The folder and each one above it, up to the repository's root. */
function foldersUp(from: string): string[] {
	const folders: string[] = [];
	for (let folder = resolve(from); ; folder = dirname(folder)) {
		folders.push(folder);
		if (existsSync(join(folder, ".git")) || dirname(folder) === folder)
			return folders;
	}
}

function packageManagerOf(folder: string): PackageManager {
	for (const each of foldersUp(folder))
		for (const [lockfile, manager] of LOCKFILES)
			if (existsSync(join(each, lockfile))) return manager;
	return "npm";
}

/**
 * C3 #4: a JS package not installed (no node_modules in its folder nor one above, a workspace's root included): the
 * install its lockfile implies, run once before it can serve; undefined once installed.
 */
export function packagesInstallLineOf(folder: string): string | undefined {
	if (!existsSync(join(folder, "package.json"))) return undefined;
	const installed = foldersUp(folder).some((each) =>
		existsSync(join(each, "node_modules")),
	);
	return installed ? undefined : `${packageManagerOf(folder)} install`;
}

/** The package's own script that runs LangGraph's `dev`: `serve` first, then `dev`, then any. */
function devScriptOf(folder: string): [name: string, body: string] | undefined {
	try {
		const { scripts = {} } = JSON.parse(
			readFileSync(join(folder, "package.json"), "utf8"),
		) as { scripts?: Record<string, string> };
		const running = Object.entries(scripts).filter(([, body]) =>
			RUNS_LANGGRAPH_DEV.test(body),
		);
		return (
			running.find(([name]) => name === "serve") ??
			running.find(([name]) => name === "dev") ??
			running[0]
		);
	} catch {
		return undefined;
	}
}

/** `npm run x -- <args>`; the others pass what follows the script's name to it. */
function runScript(manager: PackageManager, name: string, args: string[]) {
	const passed = args.length
		? ` ${manager === "npm" ? "-- " : ""}${args.join(" ")}`
		: "";
	return `${manager} run ${name}${passed}`;
}

const EXEC_OF: Record<PackageManager, string> = {
	pnpm: "pnpm exec",
	yarn: "yarn",
	bun: "bunx",
	npm: "npm exec --",
};

/** Where the command runs, and the command; `serveFolder`: the folder `langgraph.json` is in. */
export function projectServeCommand(
	serveFolder: string,
	language: "js" | "python",
	port: number,
): { folder: string; command: string } {
	const place = (() => {
		try {
			return projectPlaceOf(serveFolder);
		} catch {
			// a gbench.json that does not parse says nothing of serving: the project's own files do
			return undefined;
		}
	})();
	const serve = place?.config.versions.serve;
	if (place && serve)
		return {
			folder: place.folder,
			command: withoutReload(serve.replaceAll("{port}", String(port))),
		};
	if (language === "python")
		return {
			folder: serveFolder,
			command: langGraphDevCommand(language, serveFolder, port),
		};
	const manager = packageManagerOf(serveFolder);
	const script = devScriptOf(serveFolder);
	if (script) {
		const [name, body] = script;
		const args = [
			...(/--no-reload\b/.test(body) ? [] : ["--no-reload"]),
			// T87: said even where the script names it (a hard-coded 2024): the line shows its port, the last one taking it
			`--port ${port}`,
		];
		return { folder: serveFolder, command: runScript(manager, name, args) };
	}
	const installed = foldersUp(serveFolder).some((folder) =>
		existsSync(join(folder, "node_modules", "@langchain", "langgraph-cli")),
	);
	const npx = langGraphDevCommand(language, serveFolder, port);
	return {
		folder: serveFolder,
		command: installed
			? npx.replace(
					"npx @langchain/langgraph-cli",
					`${EXEC_OF[manager]} langgraphjs`,
				)
			: npx,
	};
}
