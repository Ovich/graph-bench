// The examples' stand-in for Anthropic (examples/anthropic-stub) as an env serves a project on it: started on a free
// loopback port, detached so it outlives the setup script, and the project's .env written the way a person would, its
// base URL and a placeholder key the stand-in accepts, never a real one. The fresh and the upgrade env both start here;
// down.ts stops it by its PID.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { freeLoopbackPort } from "../../apps/gbench/src/lib/free-port";
import { killTree } from "../../tools/dev-field/supervisor";
import { repoRoot } from "./newcomer-setup";

const STAND_IN = join(repoRoot, "examples/anthropic-stub/anthropic-stub.mjs");
const SERVE_LIMIT_MS = 180_000;
/** The key the project's .env carries: the stand-in takes any, and this one is no one's. */
export const STAND_IN_KEY = "stub-not-a-key";

/** A process the env started that did not come up: what was started is stopped before it is said. */
export class EnvProcessFailed extends Error {}

/** A process that outlives the setup script: its own group, nothing inherited on its stdio. */
export function startDetached(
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
	if (!started.pid)
		throw new EnvProcessFailed(`could not start: ${commandLine}`);
	return started.pid;
}

/** Resolves once `url` answers; throws after SERVE_LIMIT_MS. */
export async function answering(url: string, what: string): Promise<void> {
	const until = Date.now() + SERVE_LIMIT_MS;
	while (Date.now() < until) {
		const answered = await fetch(url).then(
			() => true,
			() => false,
		);
		if (answered) return;
		await Bun.sleep(500);
	}
	throw new EnvProcessFailed(
		`${what} did not answer ${url} within ${SERVE_LIMIT_MS / 1000} s`,
	);
}

/**
 * The stand-in started and `projectFolder`'s .env pointed at it: the project's graphs then call it with no key. `env`
 * is the stand-in's environment, keys already removed. Stopped again if it does not answer.
 */
export async function projectOnStandIn(
	projectFolder: string,
	env: NodeJS.ProcessEnv,
): Promise<{ pid: number; port: number }> {
	const node = Bun.which("node");
	if (!node) throw new EnvProcessFailed("node is not on PATH");
	const port = freeLoopbackPort();
	const pid = startDetached(`"${node}" "${STAND_IN}" ${port}`, repoRoot, env);
	try {
		await answering(`http://127.0.0.1:${port}/`, "the stand-in");
	} catch (failure) {
		killTree(pid);
		throw failure;
	}
	writeFileSync(
		join(projectFolder, ".env"),
		`ANTHROPIC_BASE_URL=http://127.0.0.1:${port}\nANTHROPIC_API_KEY=${STAND_IN_KEY}\nLANGSMITH_TRACING=false\n`,
	);
	return { pid, port };
}
