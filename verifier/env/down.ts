// bun verifier/env/down.ts --env <env.json>: an environment stopped. Each process its setup started (up.ts's supervisor,
// fresh.ts's stand-in and hooked app) by its PID and its tree, never by a name; the supervisor goes first, so nothing
// restarts. A prepared env then has each project's bench (its instance and version servers) stopped by `gbench --stop`
// and the Python example's capture taken off as `dev:field` does at Ctrl+C. Then says what is left: a port still answering.
import { killTree } from "../../tools/dev-field/supervisor";
import type { PreparedEnv } from "./env-json";
import { readEnv } from "./env-json";
import { answers, flagOf, gbenchIn, isAlive } from "./prepared";

const file = flagOf(process.argv, "env");
if (!file) {
	console.error("down: --env <env.json>");
	process.exit(2);
}
/** A prepared env's benches stopped, and the Python example's capture taken off. */
function stopBenches(prepared: PreparedEnv): void {
	for (const project of ["js", "py"] as const)
		console.log(
			`${project}: ${gbenchIn(prepared, project, ["--stop"]).out.trim().split("\n")[0]}`,
		);
	// dev:field turns capture on for py-graph and off at Ctrl+C; a stop by PID skips that
	console.log(
		`py: capture off: ${gbenchIn(prepared, "py", ["capture", "off"]).out.trim().split("\n")[0]}`,
	);
	// capture off ran a bench again: stopped once more
	gbenchIn(prepared, "py", ["--stop"]);
}

const env = readEnv(file);
// the supervisor first: it would start a stopped instance again
for (const pid of env.pids) killTree(pid);
if (env.prepared) stopBenches(env.prepared);
await Bun.sleep(2_000);
const left: string[] = [];
for (const pid of env.pids) if (isAlive(pid)) left.push(`pid ${pid}`);
for (const [name, port] of Object.entries(env.ports))
	if (port && (await answers(`http://127.0.0.1:${port}/`)))
		left.push(`${name} port ${port}`);
console.log(
	left.length ? `left running: ${left.join(", ")}` : "down: nothing left",
);
process.exit(left.length ? 1 : 0);
