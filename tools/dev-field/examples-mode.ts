// `--examples` (dev tooling, never shipped): a normal, read-write instance run from source in a dev home of its own,
// over the example Agent Server and the Anthropic stand-in. Nothing here touches ~/.graph-bench: the instance and the
// CLI run with a home under `.dev-field/`. The placeholder key below goes only to the stand-in's child processes.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { canonicalFolder } from "../../apps/gbench/src/instance/instance-record";
import { folderHash } from "../../apps/gbench/src/lib/folder-hash";
import { DEV_PORT, EXAMPLES_PORTS } from "./config";
import type { Service } from "./supervisor";
import { waitForUrl } from "./supervisor";

/** The example project's Python environment: this checkout's, else the main checkout's (a worktree has none). */
function pythonEnvironment(repo: string): string {
	const here = join(repo, "examples", "py-graph", ".venv");
	if (existsSync(here)) return here;
	const common = Bun.spawnSync(
		["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
		{ cwd: repo, windowsHide: true },
	);
	const main = join(
		dirname(common.stdout.toString().trim()),
		"examples",
		"py-graph",
		".venv",
	);
	if (existsSync(main)) return main;
	throw new Error(
		"no examples/py-graph/.venv: run `uv sync` in examples/py-graph first",
	);
}

/** The environment a dev instance and the CLI share: a home of the dev tooling's own. */
export const devHomeEnv = (devHome: string) => ({
	USERPROFILE: join(devHome, "home"),
	HOME: join(devHome, "home"),
});

export async function examplesServices(
	repo: string,
	devHome: string,
	watched: string[],
): Promise<Service[]> {
	const { instance, py, stub } = EXAMPLES_PORTS;
	const project = canonicalFolder(join(repo, "examples", "py-graph"));
	const home = devHomeEnv(devHome);
	const secret = Buffer.from(
		crypto.getRandomValues(new Uint8Array(32)),
	).toString("base64url");
	rmSync(join(devHome, "home"), { recursive: true, force: true });
	mkdirSync(join(devHome, "home", ".graph-bench", "instances"), {
		recursive: true,
	});
	const recordFile = join(
		devHome,
		"home",
		".graph-bench",
		"instances",
		`${folderHash(project)}.json`,
	);
	const writeRecord = (pid: number) =>
		writeFileSync(
			recordFile,
			JSON.stringify({
				folder: project,
				port: instance,
				secret,
				pid,
				startedAt: new Date().toISOString(),
			}),
		);
	const stubUrl = `http://127.0.0.1:${stub}`;
	const venv = pythonEnvironment(repo);

	// Attach the example server once both answer; the instance then follows it.
	void (async () => {
		await waitForUrl(`http://127.0.0.1:${py}/ok`, 120_000);
		await waitForUrl(`http://127.0.0.1:${instance}/`, 60_000);
		Bun.spawn(
			[
				process.execPath,
				join(repo, "apps", "gbench", "src", "main.ts"),
				"attach",
				`http://127.0.0.1:${py}`,
			],
			{
				cwd: join(repo, "examples", "py-graph"),
				env: { ...process.env, ...home },
				stdio: ["ignore", "ignore", "ignore"],
				windowsHide: true,
			},
		);
	})().catch((error) => console.error(`dev-field: attach failed: ${error}`));

	return [
		{
			name: "stand-in",
			cmd: ["node", "examples/anthropic-stub/anthropic-stub.mjs", String(stub)],
			cwd: repo,
			keepAlive: true,
		},
		{
			name: "example server",
			cmd: [
				join(venv, "Scripts", "langgraph.exe"),
				"dev",
				"--no-browser",
				"--host",
				"127.0.0.1",
				"--port",
				String(py),
			],
			cwd: join(repo, "examples", "py-graph"),
			// The placeholder key is for the stand-in alone; LangSmith stays off.
			env: {
				ANTHROPIC_API_URL: stubUrl,
				ANTHROPIC_API_KEY: "stub-not-a-key",
				LANGSMITH_TRACING: "false",
				PATH: `${join(venv, "Scripts")};${process.env.PATH ?? ""}`,
			},
			keepAlive: true,
		},
		{
			name: "instance",
			cmd: [
				process.execPath,
				join(repo, "apps", "gbench", "src", "main.ts"),
				"__serve-instance",
				project,
			],
			cwd: repo,
			// The bench's own client sends a lab's calls to the stand-in, with a placeholder key.
			env: {
				...home,
				GBENCH_ANTHROPIC_API_KEY: "stub-not-a-key",
				GBENCH_ANTHROPIC_BASE_URL: stubUrl,
			},
			restartOn: watched,
			keepAlive: true,
			onStart: writeRecord,
		},
		{
			name: "page",
			cmd: [
				process.execPath,
				"tools/dev-field/instance-proxy.ts",
				String(DEV_PORT),
				String(instance),
				secret,
			],
			cwd: repo,
			restartOn: [join(repo, "tools", "dev-field")],
			keepAlive: true,
		},
	];
}
