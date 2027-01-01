// What puts a version's packages in the bench's copy of it: the project's own install where gbench.json names one, else
// what its lockfile says, by the lockfile's own tool, in the folder the lockfile is in. Read from the files on disk, or
// from a commit before any copy is made of it.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import type { ProjectLanguage } from "../lib/langgraph-dev-command";
import {
	type GbenchJson,
	NO_INSTALL,
	servedFolderOf,
} from "./reading/project-config";
import { filesInCommit, textInCommit } from "./reading/version-git";

/** The files of one version, each path from its root with `/`. */
interface VersionFiles {
	namesIn(folder: string): readonly string[];
	text(path: string): string | undefined;
}

/** How one kind of lockfile is installed, and the folder that leaves beside it. */
interface LockedInstall {
	language: ProjectLanguage;
	installed: string;
	/** The tool, as package.json's `packageManager` names it. */
	tool: string;
	command(lockfile: string | undefined): string;
}

const IN_VENV =
	process.platform === "win32"
		? ["python", ".venv\\Scripts\\python"]
		: ["python3", ".venv/bin/python"];

const always = (command: string) => () => command;
const bun = {
	language: "js",
	installed: "node_modules",
	tool: "bun",
	command: always("bun install --frozen-lockfile"),
} satisfies LockedInstall;
const LOCKFILES: Record<string, LockedInstall> = {
	"pnpm-lock.yaml": {
		language: "js",
		installed: "node_modules",
		tool: "pnpm",
		command: always("pnpm install --frozen-lockfile"),
	},
	"bun.lock": bun,
	"bun.lockb": bun,
	"package-lock.json": {
		language: "js",
		installed: "node_modules",
		tool: "npm",
		command: always("npm ci"),
	},
	"yarn.lock": {
		language: "js",
		installed: "node_modules",
		tool: "yarn",
		// from yarn 2 on the lockfile says its own version, and the flag has another name
		command: (lockfile) =>
			`yarn install ${/^__metadata:/m.test(lockfile ?? "") ? "--immutable" : "--frozen-lockfile"}`,
	},
	"uv.lock": {
		language: "python",
		installed: ".venv",
		tool: "uv",
		command: always("uv sync --frozen"),
	},
	"poetry.lock": {
		language: "python",
		installed: ".venv",
		tool: "poetry",
		command: always(
			"poetry config virtualenvs.in-project true --local && poetry install",
		),
	},
	// on Windows its dev server needs colorama, and does not say so
	"requirements.txt": {
		language: "python",
		installed: ".venv",
		tool: "pip",
		command: always(
			`${IN_VENV[0]} -m venv .venv && ${IN_VENV[1]} -m pip install -r requirements.txt "langgraph-cli[inmem]"${process.platform === "win32" ? " colorama" : ""}`,
		),
	},
};

/** A version's install: its command, the folder it runs in (from the version's root), what it leaves there. */
export interface PackagesInstall {
	command: string;
	folder: string;
	/** Its folders once installed; without one of them it is installed again. */
	leaves: string[];
	/** What says so: gbench.json, or the lockfile. */
	from: string;
}

/** What a version needs before it is served: an install, nothing, or packages nothing says how to install. */
export type PackagesNeeded =
	| { install: PackagesInstall }
	| { install?: undefined; lacking?: string };

const onDisk = (root: string): VersionFiles => ({
	namesIn: (folder) => {
		const path = join(root, folder);
		return existsSync(path) ? readdirSync(path) : [];
	},
	text: (path) =>
		existsSync(join(root, path))
			? readFileSync(join(root, path), "utf8")
			: undefined,
});

/** A commit's files, each folder listed and each file read once: a commit does not change, a git process costs. */
function inCommit(repoRoot: string, commit: string): VersionFiles {
	const names = new Map<string, readonly string[]>();
	const texts = new Map<string, string | undefined>();
	return {
		namesIn: (folder) => {
			const listed =
				names.get(folder) ?? filesInCommit(repoRoot, commit, folder);
			names.set(folder, listed);
			return listed;
		},
		text: (path) => {
			if (!texts.has(path))
				texts.set(path, textInCommit(repoRoot, commit, path));
			return texts.get(path);
		},
	};
}

/** A folder, then each one above it to the root (`""`): a workspace's lockfile is there. */
function levelsOf(folder: string): string[] {
	const parts = folder.split("/").filter(Boolean);
	return [...parts, ""].map((_, up) =>
		parts.slice(0, parts.length - up).join("/"),
	);
}

interface Place {
	config: GbenchJson;
	/** The project's folder from the repository's root, and the one its graphs are served from. */
	inRepo: string;
	served: string;
	language: ProjectLanguage | undefined;
}

/** What says what a package.json needs, read for its `dependencies` and its tool. */
interface PackageJson {
	packageManager?: string;
	dependencies?: object;
	devDependencies?: object;
}

function packageJsonIn(files: VersionFiles, folder: string): PackageJson {
	try {
		return JSON.parse(files.text(posix.join(folder, "package.json")) ?? "{}");
	} catch {
		return {};
	}
}

function packagesIn(
	files: VersionFiles,
	{ config, inRepo, served, language }: Place,
): PackagesNeeded {
	const { install, serve, copy = [] } = config.versions;
	const levels = levelsOf(served);
	const locksIn = (folder: string) =>
		Object.keys(LOCKFILES).filter(
			(name) =>
				(!language || LOCKFILES[name]?.language === language) &&
				files.namesIn(folder).includes(name),
		);
	// V1-54: the person says the commit needs no install
	if (install === NO_INSTALL) return {};
	const nearest = levels.find((folder) => locksIn(folder).length);
	const locks = nearest === undefined ? [] : locksIn(nearest);
	if (install)
		return {
			install: {
				command: install,
				folder: inRepo,
				from: "gbench.json",
				// where a project of its own install puts requirements.txt's is its own matter
				leaves: locks
					.filter((name) => name !== "requirements.txt")
					.map((name) =>
						posix.join(nearest ?? "", LOCKFILES[name]?.installed ?? ""),
					),
			},
		};
	// the person's own files bring them
	if (copy.some((path) => /(^|\/)(node_modules|\.venv)\/?$/.test(path)))
		return {};
	if (nearest !== undefined) {
		const tool = packageJsonIn(files, nearest).packageManager?.split("@")[0];
		const name = (locks.find((each) => LOCKFILES[each]?.tool === tool) ??
			locks[0]) as string;
		const { command, installed } = LOCKFILES[name] as LockedInstall;
		return {
			install: {
				command: command(files.text(posix.join(nearest, name))),
				folder: nearest,
				from: name,
				leaves: [posix.join(nearest, installed)],
			},
		};
	}
	// a Python project with no lockfile is resolved by `uv run` itself, or served by what the machine has
	if (serve || language !== "js") return {};
	const { dependencies, devDependencies } = packageJsonIn(
		files,
		levels.find((folder) => files.namesIn(folder).includes("package.json")) ??
			"",
	);
	const needs = Object.keys({ ...dependencies, ...devDependencies }).length;
	return needs
		? {
				lacking:
					'the bench serves each version from a copy of its commit, where package.json\'s packages are to be installed, and the commit holds no lockfile: commit it, or say how in gbench.json at the project\'s root: { "versions": { "install": "npm install" } }',
			}
		: {};
}

const placeIn = (config: GbenchJson, inRepo: string, folder: string): Place => {
	const { path, language } = servedFolderOf(folder);
	return {
		config,
		inRepo,
		served: posix.join(inRepo, path).replace(/^\.$/, ""),
		language,
	};
};

/** What the version in the worktree `root` needs, its project at `inRepo` there. */
export const packagesOnDisk = (
	config: GbenchJson,
	root: string,
	inRepo: string,
): PackagesNeeded =>
	packagesIn(onDisk(root), placeIn(config, inRepo, join(root, inRepo)));

/** What a commit needs, the project's folder read in the checkout it is asked from. */
export const packagesInCommit = (
	config: GbenchJson,
	{
		repoRoot,
		commit,
		inRepo,
	}: {
		repoRoot: string;
		commit: string;
		inRepo: string;
	},
): PackagesNeeded =>
	packagesIn(
		inCommit(repoRoot, commit),
		placeIn(config, inRepo, join(repoRoot, inRepo)),
	);

/** `npm ci, in apps/desk (package-lock.json)`. */
export const installText = ({ command, folder, from }: PackagesInstall) =>
	`${command}${folder ? `, in ${folder}` : ""} (${from})`;
