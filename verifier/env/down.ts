// bun verifier/env/down.ts --env <env.json>: the prepared environment stopped. Each project's bench (its instance and
// version servers) by `gbench --stop`, each process up.ts started by its PID and its tree, never by a name; the
// Python example's capture taken off as `dev:field` does at Ctrl+C. The supervisor goes first, so nothing restarts. Then says what is left: a port still answering.
import { killTree } from "../../tools/dev-field/supervisor";
import { readEnv } from "./env-json";
import { answers, flagOf, gbenchIn, isAlive, preparedOf } from "./prepared";

const file = flagOf(process.argv, "env");
if (!file) {
	console.error("down: --env <env.json>");
	process.exit(2);
}
const env = readEnv(file);
const prepared = preparedOf(env);
// the supervisor first: it would start a stopped instance again
for (const pid of env.pids) killTree(pid);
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
