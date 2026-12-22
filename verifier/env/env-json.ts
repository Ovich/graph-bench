// env.json: what a prepared or fresh verification environment holds, written by its setup script and read by the
// verifier and the other env scripts (verifier-kit "The two environments").
import { readFileSync, writeFileSync } from "node:fs";

/** What the fresh-install environment adds: the newcomer's project, plugin and candidate, nothing started. */
export interface FreshInstall {
	/** The temp git repository holding the copy of examples/js-graph. */
	project: string;
	/** The temp plugin folder holding the skill checkout's marketplace and plugin. */
	plugin: string;
	/** The packed candidate's tarballs (`npm pack` of the build under test): the main package and this host's binary. */
	candidate: string[];
	/** The line a newcomer runs in `project` to install the candidate. */
	install: string;
	/** The version the candidate packs. */
	candidateVersion: string;
	/** The version the skill's guide pins (`npx -y graph-bench@<pin>`), if any: a pin not the candidate fetches the registry's. */
	skillPin: string | null;
}

export interface EnvJson {
	kind: "prepared" | "fresh";
	/** The commit under test. */
	sha: string;
	/** The temp bench home (GBENCH_HOME). */
	home: string;
	/** The command that runs gbench in this env. */
	gbench: string;
	/** The page's address; empty while nothing serves it (fresh). */
	page: string;
	ports: { page: number; js: number; py: number; app: number; stub: number };
	/** The processes the setup script started, stopped by down.ts. */
	pids: number[];
	fixtures: {
		runs: Record<string, string>;
		experiments: Record<string, string>;
		labs: Record<string, string>;
	};
	never_touch: string[];
	fresh?: FreshInstall;
}

export const NEVER_TOUCH = [
	"~/.graph-bench",
	"4174",
	"2024",
	"2025",
	"C:\\JOBAPP*",
	"ANTHROPIC_API_KEY",
];

export function readEnv(path: string): EnvJson {
	return JSON.parse(readFileSync(path, "utf8")) as EnvJson;
}

export function writeEnv(path: string, env: EnvJson): void {
	writeFileSync(path, `${JSON.stringify(env, null, "\t")}\n`);
}
