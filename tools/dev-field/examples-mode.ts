// `--examples` (dev tooling, never shipped): a normal, read-write instance run from source in a dev home of its own,
// over the example Agent Server and the Anthropic stand-in. Nothing here touches ~/.graph-bench: the instance and the
// CLI run with a home under `.dev-field/`. The placeholder key below goes only to the stand-in's child processes.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname, join } from "node:path";
import { canonicalFolder } from "../../apps/gbench/src/instance/instance-record";
import { folderHash } from "../../apps/gbench/src/lib/folder-hash";
import { git } from "../../apps/gbench/src/lib/git";
import { DEV_PORT, EXAMPLES_PORTS } from "./config";
import type { Service } from "./supervisor";
import { waitForUrl } from "./supervisor";

/** An example's installed folder (a venv, node_modules): this checkout's, else the main checkout's (a worktree has none). */
export function installedInCheckout(
	repo: string,
	relative: string,
	installHint: string,
): string {
	const here = join(repo, relative);
	if (existsSync(here)) return here;
	const common = git(
		repo,
		"rev-parse",
		"--path-format=absolute",
		"--git-common-dir",
	);
	const main = join(dirname(common.output.trim()), relative);
	if (existsSync(main)) return main;
	throw new Error(`no ${relative}: ${installHint}`);
}

/**
 * V3-2: the example server's venv is the one `capture on` hooked. Read before it, a worktree with no `.venv` yet got the
 * main checkout's, then `capture on`'s `uv run` made this checkout's and wrote the hook's `.pth` there: the server ran
 * unhooked. So `capture on` runs first, and the venv is read after it.
 */
export function exampleVenvAfterCaptureOn<Answer>(
	repo: string,
	turnCaptureOn: () => Answer,
): { venv: string; captureAnswer: Answer } {
	const captureAnswer = turnCaptureOn();
	const venv = installedInCheckout(
		repo,
		join("examples", "py-graph", ".venv"),
		"run `uv sync` in examples/py-graph first",
	);
	return { venv, captureAnswer };
}

/** The dev home of an earlier run: its folders are cut to their owner without inheritance (Windows), so grant first. */
export function removeHome(home: string): void {
	try {
		rmSync(home, { recursive: true, force: true });
	} catch {
		Bun.spawnSync(
			[
				"icacls",
				home,
				"/grant",
				`${userInfo().username}:(OI)(CI)F`,
				"/T",
				"/C",
			],
			{
				stdout: "ignore",
				stderr: "ignore",
				windowsHide: true,
			},
		);
		rmSync(home, { recursive: true, force: true });
	}
}

/** The environment a dev instance and the CLI share: a home of the dev tooling's own, the bench's home in it even when
 * the shell names another. */
export const devHomeEnv = (devHome: string) => ({
	USERPROFILE: join(devHome, "home"),
	HOME: join(devHome, "home"),
	GBENCH_HOME: join(devHome, "home", ".graph-bench"),
	GBENCH_NO_HUB: "1",
});

/** key-per-send#1251: what a CLI `resend` carries to the stand-in, a placeholder key; the instance holds none. */
export const sendEnv = () => ({
	GBENCH_ANTHROPIC_API_KEY: "stub-not-a-key",
	GBENCH_ANTHROPIC_BASE_URL: `http://127.0.0.1:${EXAMPLES_PORTS.stub}`,
});

export async function examplesServices(
	repo: string,
	devHome: string,
	watched: string[],
): Promise<{ services: Service[]; cleanup: () => void }> {
	const { instance, py, stub, empty } = EXAMPLES_PORTS;
	const project = canonicalFolder(join(repo, "examples", "py-graph"));
	const home = devHomeEnv(devHome);
	const secret = Buffer.from(
		crypto.getRandomValues(new Uint8Array(32)),
	).toString("base64url");
	removeHome(join(devHome, "home"));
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
	const gbench = (...args: string[]) =>
		Bun.spawnSync(
			[
				process.execPath,
				// `capture on` writes the example's .env: gbench never reads it (it refuses to run once it has)
				"--no-env-file",
				join(repo, "apps", "gbench", "src", "main.ts"),
				...args,
			],
			{
				cwd: join(repo, "examples", "py-graph"),
				env: { ...process.env, ...home },
				windowsHide: true,
			},
		);
	// Exact capture for the example project's own environment (its .venv and .env): its calls are `capture: exact`.
	// `capture off` at the end takes out what `on` wrote, so the environment is left as it was found.
	console.log(
		`resends carry GBENCH_ANTHROPIC_API_KEY=stub-not-a-key and GBENCH_ANTHROPIC_BASE_URL=${stubUrl} (the feed sets them on its CLI calls)`,
	);
	const { venv, captureAnswer: captured } = exampleVenvAfterCaptureOn(
		repo,
		() =>
			gbench("capture", "on", "--ok", "the dev field records its examples"),
	);
	console.log(
		captured.exitCode === 0
			? "capture on for examples/py-graph (off again at Ctrl+C)"
			: `capture on refused: ${captured.stdout.toString().trim().split("\n")[0]}`,
	);

	// Attach the example server once both answer; the instance then follows it.
	void (async () => {
		await waitForUrl(`http://127.0.0.1:${py}/ok`, 120_000);
		await waitForUrl(`http://127.0.0.1:${instance}/`, 60_000);
		Bun.spawn(
			[
				process.execPath,
				"--no-env-file",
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

	const services: Service[] = [
		{
			name: "empty server",
			cmd: [process.execPath, "tools/dev-field/empty-server.ts", String(empty)],
			cwd: repo,
			keepAlive: true,
		},
		{
			name: "stand-in",
			cmd: ["node", "examples/anthropic-stub/anthropic-stub.mjs", String(stub)],
			cwd: repo,
			keepAlive: true,
		},
		{
			name: "example server",
			// the CLI's module, not its langgraph.exe: a uv venv's launcher fails to canonicalize from another checkout
			cmd: [
				join(venv, "Scripts", "python.exe"),
				"-m",
				"langgraph_cli",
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
				PYTHONIOENCODING: "utf-8",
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
			// key-per-send#1251: the instance holds no key; each CLI `resend` carries `sendEnv()`
			env: home,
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
	return { services, cleanup: () => void gbench("capture", "off") };
}
