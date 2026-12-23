// The JS stack of the `store` and `experiment` feeds (dev tooling, never shipped): a scratch copy of examples/js-graph
// (its own git repository, a declared `store.seed`, the stand-in's placeholder key in its .env alone), served on 2196
// under `gbench record` so the Node hook captures its store, against the stand-in. Python's hook has no store capture,
// so these feeds run here and not on `--examples`' py-graph. Every process it starts is stopped by its PID.
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "../../apps/gbench/src/lib/git";
import { EXAMPLES_PORTS, JS_STACK_PORTS } from "./config";
import { devHomeEnv, installedInCheckout } from "./examples-mode";
import { killTree, waitForUrl } from "./supervisor";

/** The scratch project the JS feeds run in: one per dev home, kept between feeds so their records add up. */
export const jsProjectOf = (devHome: string) => join(devHome, "js-app");

/** What the declared `store.seed` names: every namespace intake_js reads or writes, per user. */
const STORE_SEED = [
	["documents"],
	["soft_skills", "{userId}"],
	["profile", "{userId}"],
	["profile_writes", "{userId}"],
];
/** The users the server's store holds before the first run: each a CV, skills, a note and a profile item to delete. */
const SERVED_USERS = ["u1", "u2"];

/** How the bench runs in the scratch project: from source, its .env (the stand-in's key) never read into gbench. */
export const gbenchArgv = (repo: string) => [
	process.execPath,
	"--no-env-file",
	join(repo, "apps", "gbench", "src", "main.ts"),
];

const stubUrlOf = (port: number) => `http://127.0.0.1:${port}`;
const answers = (url: string) =>
	fetch(url, { signal: AbortSignal.timeout(2000) })
		.then(() => true)
		.catch(() => false);

/** The scratch project, made once from this checkout's examples/js-graph; its .env written each start (the stub's port). */
function prepareProject(repo: string, devHome: string, stubPort: number) {
	const project = jsProjectOf(devHome);
	if (!existsSync(join(project, ".git"))) {
		mkdirSync(project, { recursive: true });
		const archive = join(devHome, "js-app.tar");
		git(repo, "archive", "-o", archive, "HEAD:examples/js-graph");
		// tar reads the archive by a relative name: a `C:` path is a remote host to it
		Bun.spawnSync(["tar", "-xf", "js-app.tar", "-C", "js-app"], {
			cwd: devHome,
			windowsHide: true,
		});
		const modules = installedInCheckout(
			repo,
			join("examples", "js-graph", "node_modules"),
			"run `npx -y yarn@1.22.22 install` in examples/js-graph first",
		);
		Bun.spawnSync(
			process.platform === "win32"
				? ["cmd", "/c", "mklink", "/J", "node_modules", modules]
				: ["ln", "-s", modules, "node_modules"],
			{ cwd: project, windowsHide: true, stdout: "ignore" },
		);
		writeFileSync(
			join(project, "gbench.json"),
			`${JSON.stringify({ store: { seed: STORE_SEED } }, null, 2)}\n`,
		);
		git(project, "init", "-q", "-b", "main");
		git(project, "add", ".");
		git(
			project,
			"-c",
			"user.name=dev field",
			"-c",
			"user.email=dev-field@localhost",
			"commit",
			"-qm",
			"the example",
		);
	}
	// .env is ignored by the example's .gitignore: the placeholder key reaches the app's process and its versions only
	const stub = stubUrlOf(stubPort);
	writeFileSync(
		join(project, ".env"),
		`ANTHROPIC_API_KEY=stub-not-a-key\nANTHROPIC_API_URL=${stub}\nANTHROPIC_BASE_URL=${stub}\nLANGSMITH_TRACING=false\n`,
	);
	return project;
}

/** What the server's store holds for a served user before intake_js reads it. */
async function seedServedStore(url: string) {
	const put = (namespace: string[], key: string, value: object) =>
		fetch(`${url}/store/items`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ namespace, key, value }),
		});
	for (const user of SERVED_USERS) {
		await put(["documents"], `cv-${user}`, {
			owner: user,
			kind: "cv",
			text: "Warehouse picker, 3 years",
		});
		await put(["soft_skills", user], "list", { skills: ["patience", "care"] });
		await put(["profile", user], "note", {
			text: "Stocked shelves and trained new pickers",
		});
		await put(["profile_writes", user], "w-0", {
			field: "duty",
			text: "Stocked shelves",
		});
	}
}

export interface JsStack {
	project: string;
	stubPort: number;
	/** The processes this start made (the record wrapper and its server tree; the stand-in when it started one). */
	pids: number[];
	/** The environment a CLI call in the project takes: the dev home, the stand-in's placeholder key for a resend. */
	cliEnv: Record<string, string>;
	stop: () => void;
}

/** One process of the stack: its output to a log under the dev home; detached, it outlives the caller (`verifier/env/up`). */
function started(
	name: string,
	cmd: string[],
	{
		cwd,
		env,
		logs,
		detached,
	}: { cwd: string; env: NodeJS.ProcessEnv; logs: string; detached: boolean },
): ChildProcess {
	const log = openSync(join(logs, `${name}.log`), "w");
	// detached on Windows: under a PowerShell of its own, for `gbench record` stops its app once any process between it
	// and its launching shell ends (this script ends first); that PowerShell, which needs a console, run by a keeper
	const line =
		detached && process.platform === "win32"
			? [
					process.execPath,
					join(import.meta.dir, "shell-keeper.ts"),
					"powershell",
					"-NoProfile",
					"-NonInteractive",
					"-Command",
					`& ${cmd.map((word) => `'${word.replaceAll("'", "''")}'`).join(" ")}`,
				]
			: cmd;
	const child = spawn(line[0] as string, line.slice(1), {
		cwd,
		env,
		stdio: ["ignore", log, log],
		windowsHide: true,
		detached,
		// npx is a .cmd on Windows
		shell: process.platform === "win32" && line[0] === "npx",
	});
	if (detached) child.unref();
	return child;
}

/** The stack up: the stand-in (`--examples`' one when it answers), the JS example under `gbench record`, attached,
 * its store seeded. `detached`: it outlives this process, stopped later by its PIDs. */
export async function startJsStack(
	repo: string,
	devHome: string,
	{ detached = false }: { detached?: boolean } = {},
): Promise<JsStack> {
	const logs = join(devHome, "logs");
	mkdirSync(logs, { recursive: true });
	// the stand-in's placeholder key goes to the app's process alone; the shell's real keys never do
	const {
		ANTHROPIC_API_KEY: _key,
		GBENCH_ANTHROPIC_API_KEY: _benchKey,
		...shell
	} = process.env;
	const home = devHomeEnv(devHome);
	const pids: number[] = [];
	const shared = await answers(stubUrlOf(EXAMPLES_PORTS.stub));
	const stubPort = shared ? EXAMPLES_PORTS.stub : JS_STACK_PORTS.stub;
	if (!shared) {
		const stub = started(
			"js-stand-in",
			["node", "examples/anthropic-stub/anthropic-stub.mjs", String(stubPort)],
			{ cwd: repo, env: shell, logs, detached },
		);
		if (stub.pid) pids.push(stub.pid);
	}
	const project = prepareProject(repo, devHome, stubPort);
	const stub = stubUrlOf(stubPort);
	const cliEnv = {
		...home,
		GBENCH_ANTHROPIC_API_KEY: "stub-not-a-key",
		GBENCH_ANTHROPIC_BASE_URL: stub,
	};
	const server = started(
		"js-server",
		[
			...gbenchArgv(repo),
			"record",
			"--ok",
			"the dev field records",
			"--",
			"npx",
			"@langchain/langgraph-cli",
			"dev",
			"--no-browser",
			"--no-reload",
			"--host",
			"127.0.0.1",
			"--port",
			String(JS_STACK_PORTS.js),
		],
		{
			cwd: project,
			env: {
				...shell,
				...home,
				ANTHROPIC_API_KEY: "stub-not-a-key",
				ANTHROPIC_API_URL: stub,
				ANTHROPIC_BASE_URL: stub,
				LANGSMITH_TRACING: "false",
			},
			logs,
			detached,
		},
	);
	if (server.pid) pids.push(server.pid);
	const stop = () => {
		Bun.spawnSync([...gbenchArgv(repo), "--stop"], {
			cwd: project,
			env: { ...shell, ...home },
			windowsHide: true,
			stdout: "ignore",
			stderr: "ignore",
		});
		for (const pid of pids) killTree(pid);
	};
	const url = `http://127.0.0.1:${JS_STACK_PORTS.js}`;
	try {
		await waitForUrl(`${url}/ok`, 180_000);
	} catch (error) {
		stop();
		throw new Error(`the JS example did not answer: ${error}; see ${logs}`);
	}
	await seedServedStore(url);
	Bun.spawnSync([...gbenchArgv(repo), "attach", url], {
		cwd: project,
		env: { ...shell, ...home },
		windowsHide: true,
		stdout: "ignore",
	});
	return { project, stubPort, pids, cliEnv, stop };
}

/** Whether a JS stack already answers on its port (`verifier/env/up` started one): the feeds then use it as it is. */
export const jsStackAnswers = () =>
	answers(`http://127.0.0.1:${JS_STACK_PORTS.js}/ok`);
