// A home made by a previous release (verifier-kit F-upgrade): that release installed from npm, the project's app served
// on the stand-in with that release's capture hook, a few runs recorded, and the app left running, hooked by it.
// Every process runs in the env's temp home, no hub, no key; ports from the system's ephemeral range (never 2024, 4174).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { freeLoopbackPort } from "../../apps/gbench/src/lib/free-port";
import { gitEnvironment } from "../../apps/gbench/src/lib/git";
import { killTree } from "../../tools/dev-field/supervisor";
import { gitOrStop, repoRoot, stop } from "./newcomer-setup";

const STAND_IN = join(repoRoot, "examples/anthropic-stub/anthropic-stub.mjs");
const SERVE_LIMIT_MS = 180_000;
const RUNS_RECORDED = 3;
const RUN_ADDRESS = /\bagent_js\/r\d+\b/;
/** The budget's words: the stand-in answers every call, so nothing is paid. */
const STAND_IN_WORDS = "the stand-in answers, nothing is paid";
const AGENT_INPUT = {
	messages: [
		{ role: "user", content: "Count the words of: the quick brown fox" },
	],
};

/** A step of the previous release's setup that failed: what was started is stopped before it is said. */
class PreviousReleaseFailed extends Error {}

interface PreviousReleaseHome {
	/** The line that runs the previous release in this env. */
	oldGbench: string;
	ports: { js: number; stub: number };
	/** The stand-in's and the hooked app's process trees. */
	pids: number[];
	/** The runs the previous release recorded, by their address. */
	runs: Record<string, string>;
}

/** The environment of every process here: the caller's less keys, NODE_OPTIONS and git's pinning; the env's home. */
function envOfHome(home: string): NodeJS.ProcessEnv {
	const {
		ANTHROPIC_API_KEY: _key,
		GBENCH_ANTHROPIC_API_KEY: _benchKey,
		NODE_OPTIONS: _hooks,
		...kept
	} = gitEnvironment();
	return { ...kept, GBENCH_HOME: home, GBENCH_NO_HUB: "1" };
}

/** A process that outlives this script: its own group, nothing inherited on its stdio. */
function startDetached(
	commandLine: string,
	cwd: string,
	env: NodeJS.ProcessEnv,
): number {
	const started = spawn(commandLine, {
		cwd,
		env,
		shell: true,
		detached: true,
		stdio: "ignore",
		windowsHide: true,
	});
	started.unref();
	if (!started.pid) stop(`could not start: ${commandLine}`);
	return started.pid;
}

async function answering(url: string, what: string): Promise<void> {
	const until = Date.now() + SERVE_LIMIT_MS;
	while (Date.now() < until) {
		const answered = await fetch(url).then(
			() => true,
			() => false,
		);
		if (answered) return;
		await Bun.sleep(500);
	}
	throw new PreviousReleaseFailed(
		`${what} did not answer ${url} within ${SERVE_LIMIT_MS / 1000} s`,
	);
}

/** The previous release installed from npm into `folder`; its launcher's path. */
function installRelease(
	version: string,
	folder: string,
	env: NodeJS.ProcessEnv,
): string {
	mkdirSync(folder, { recursive: true });
	writeFileSync(
		join(folder, "package.json"),
		'{ "name": "previous-release", "private": true }\n',
	);
	const npm = Bun.which("npm");
	if (!npm) stop("npm is not on PATH");
	const install = Bun.spawnSync(
		[npm, "install", "--no-audit", "--no-fund", `graph-bench@${version}`],
		{
			cwd: folder,
			env,
			stdout: "inherit",
			stderr: "inherit",
			windowsHide: true,
		},
	);
	if (install.exitCode !== 0) stop(`npm install graph-bench@${version} failed`);
	return join(folder, "node_modules/graph-bench/bin/gbench.cjs").replaceAll(
		"\\",
		"/",
	);
}

/** The example's installed modules: this checkout's, else the shared checkout's (worktrees have none). */
function exampleModules(): string {
	const here = join(repoRoot, "examples/js-graph/node_modules");
	if (existsSync(here)) return here;
	const commonGit = gitOrStop(
		repoRoot,
		"rev-parse",
		"--path-format=absolute",
		"--git-common-dir",
	).trim();
	const shared = join(dirname(commonGit), "examples/js-graph/node_modules");
	if (existsSync(shared)) return shared;
	stop("examples/js-graph is not installed (yarn there first)");
}

/**
 * Makes `home` a home of graph-bench@`version`: installs it under `releaseFolder`, starts the stand-in, serves the
 * project with that release's capture hook, attaches it, records RUNS_RECORDED runs of agent_js and stops the old
 * instance. The stand-in and the hooked app stay running; on a failure every process started is stopped.
 */
export async function homeOfPreviousRelease(
	version: string,
	releaseFolder: string,
	projectFolder: string,
	home: string,
): Promise<PreviousReleaseHome> {
	const env = envOfHome(home);
	const launcher = installRelease(version, releaseFolder, env);
	const node = Bun.which("node");
	if (!node) stop("node is not on PATH");
	const old = (...args: string[]): string => {
		const ran = Bun.spawnSync([node, launcher, ...args], {
			cwd: projectFolder,
			env,
			windowsHide: true,
		});
		const said = `${ran.stdout.toString()}${ran.stderr.toString()}`;
		if (ran.exitCode !== 0)
			throw new PreviousReleaseFailed(
				`graph-bench@${version} ${args.join(" ")}: exit ${ran.exitCode}\n${said}`,
			);
		return said;
	};
	const started: number[] = [];
	try {
		const stub = freeLoopbackPort();
		started.push(
			startDetached(`"${node}" "${STAND_IN}" ${stub}`, repoRoot, env),
		);
		await answering(`http://127.0.0.1:${stub}/`, "the stand-in");

		symlinkSync(
			exampleModules(),
			join(projectFolder, "node_modules"),
			"junction",
		);
		writeFileSync(
			join(projectFolder, ".env"),
			`ANTHROPIC_BASE_URL=http://127.0.0.1:${stub}\nANTHROPIC_API_KEY=stub-not-a-key\nLANGSMITH_TRACING=false\n`,
		);
		old("capture", "on", "--yes");

		const js = freeLoopbackPort();
		started.push(
			startDetached(
				`npx -y @langchain/langgraph-cli dev --no-browser --no-reload --host 127.0.0.1 --port ${js}`,
				projectFolder,
				env,
			),
		);
		await answering(`http://127.0.0.1:${js}/ok`, "the hooked app");

		old("attach", `http://127.0.0.1:${js}`);
		old("budget", "1", "--ok", STAND_IN_WORDS);
		old("record", "on");
		const input = join(releaseFolder, "agent-input.json");
		writeFileSync(input, JSON.stringify(AGENT_INPUT));
		const runs: Record<string, string> = {};
		for (let at = 1; at <= RUNS_RECORDED; at++) {
			const address = RUN_ADDRESS.exec(
				old("run", "agent_js", "--input-file", input),
			)?.[0];
			if (address) runs[`old-run-${at}`] = address;
		}
		old("--stop");
		return {
			oldGbench: `node '${launcher}'`,
			ports: { js, stub },
			pids: started,
			runs,
		};
	} catch (failure) {
		for (const pid of started) killTree(pid);
		Bun.spawnSync([node, launcher, "--stop"], {
			cwd: projectFolder,
			env,
			windowsHide: true,
		});
		stop(String(failure instanceof Error ? failure.message : failure));
	}
}
