// `gbench.json` at the repository's root (node-replay#D1): how a version is installed, served and given the files git
// does not hold; and what a graph's replay requires.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { VersionRefused } from "./version-refused";

export interface ProjectConfig {
	versions: {
		install?: string;
		/** Holds `{port}`. */
		serve: string;
		/** Files or folders of the main checkout, relative, copied byte for byte into a version's worktree. */
		copy?: string[];
	};
	replay?: Record<string, { requires?: string[] }>;
}

export const PROJECT_CONFIG_FILE = "gbench.json";

const EXAMPLE_LINE =
	'{ "versions": { "install": "pnpm install", "serve": "npx @langchain/langgraph-cli dev --no-browser --port {port}", "copy": [".env"] } }';

export function readProjectConfig(repoRoot: string): ProjectConfig {
	const path = join(repoRoot, PROJECT_CONFIG_FILE);
	if (!existsSync(path))
		throw new VersionRefused(
			`no ${PROJECT_CONFIG_FILE} at ${repoRoot}: write how a version is served there`,
			[`write ${path}: ${EXAMPLE_LINE}`],
		);
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(path, "utf8"));
	} catch (error) {
		throw new VersionRefused(
			`${path} is not JSON: ${(error as Error).message}`,
			[`fix ${path}: ${EXAMPLE_LINE}`],
		);
	}
	return configOf(parsed, path);
}

function configOf(parsed: unknown, path: string): ProjectConfig {
	const config = (parsed ?? {}) as Record<string, unknown>;
	// node-replay#D1: the key is plural; the singular is refused, never read
	if ("version" in config)
		throw new VersionRefused(`${path} names "version": the key is "versions"`, [
			`rename "version" to "versions" in ${path}`,
		]);
	const versions = config.versions as Record<string, unknown> | undefined;
	if (typeof versions?.serve !== "string" || !versions.serve.includes("{port}"))
		throw new VersionRefused(
			`${path} needs versions.serve, a command holding {port}`,
			[`fix ${path}: ${EXAMPLE_LINE}`],
		);
	const install = versions.install;
	const copy = versions.copy;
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
			serve: versions.serve,
			...(install === undefined ? {} : { install }),
			...(copy === undefined ? {} : { copy: copy as string[] }),
		},
		...(config.replay === undefined
			? {}
			: { replay: config.replay as ProjectConfig["replay"] }),
	};
}
