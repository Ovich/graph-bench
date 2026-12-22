// env.json: what a prepared, fresh or upgrade verification environment holds, written by its setup script and read by the
// verifier and the other env scripts (verifier-kit "The two environments").
import { readFileSync, writeFileSync } from "node:fs";

/** What the fresh-install environment adds: the newcomer's project, plugin and candidate, nothing started. */
interface FreshInstall {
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
	/** The version the skill's guide pinned (`npx -y graph-bench@<pin>`), if any, before the plugin's copy was pointed at the candidate. */
	skillPin: string | null;
	/** The plugin copy's files whose `graph-bench@<pin>` lines now run the candidate's tarballs (the checkout untouched). */
	skillOnCandidate: string[];
}

/** What the upgrade environment adds: the previous release that made the home, still hooking the served app. */
interface UpgradeFrom {
	/** The previous release's version, from npm. */
	from: string;
	/** The line that runs the previous release in this env. */
	oldGbench: string;
}

/** What the prepared environment adds: its two projects, their pages and shells, the processes by role. */
export interface PreparedEnv {
	/** The checkout whose code serves the env (restart.ts reads its HEAD). */
	checkout: string;
	/** The folder `gbench` runs in for each project: the Python example, the JS stack's scratch copy. */
	projects: { py: string; js: string };
	/** Each project's page (the py one is the dev field's fixed address). */
	pages: { py: string; js: string };
	/** The variables every `gbench` of the env takes, for a shell to set (sh or PowerShell). */
	shellEnv: Record<string, string>;
	/** The JS feeds' input files (a flow that runs one again reads them here). */
	inputs: string;
	/** The started processes by role: `examples` (dev:field --examples), `js-server` (the record wrapper). */
	processes: Record<string, number>;
	/** Where each process logs. */
	logs: string;
}

export interface EnvJson {
	kind: "prepared" | "fresh" | "upgrade";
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
	upgrade?: UpgradeFrom;
	/** prepared: what it runs and where, for restart.ts, health.ts and down.ts and for a flow's steps. */
	prepared?: PreparedEnv;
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
