// bun verifier/env/restart.ts --env <env.json> --code: after a fix is delivered into the env's checkout, only what serves
// the code restarts. The Python project's instance is stopped and dev:field's supervisor starts it again, its page
// bundled anew from apps/page (its own watch sees apps/gbench/src alone); the JS
// project's bench is stopped and started again (its instance and version servers); the JS server under `gbench record`
// too when the hook (apps/gbench/capture) changed since the env's commit. The records and fixtures stay. env.json takes
// the new commit, pages and PIDs.

import { dirname } from "node:path";
import { git } from "../../apps/gbench/src/lib/git";
import { DEV_PORT } from "../../tools/dev-field/config";
import { startJsStack } from "../../tools/dev-field/js-stack";
import { killTree, waitForUrl } from "../../tools/dev-field/supervisor";
import { readEnv, writeEnv } from "./env-json";
import { flagOf, gbenchIn, pageIn, preparedOf } from "./prepared";

const file = flagOf(process.argv, "env");
if (!file || !process.argv.includes("--code")) {
	console.error("restart: --env <env.json> --code");
	process.exit(2);
}
for (const name of [
	"ANTHROPIC_API_KEY",
	"GBENCH_ANTHROPIC_API_KEY",
	"GBENCH_HOME",
])
	delete process.env[name];
const env = readEnv(file);
const prepared = preparedOf(env);
const head = git(prepared.checkout, "rev-parse", "HEAD").output.trim();
const hookChanged =
	git(
		prepared.checkout,
		"diff",
		"--name-only",
		env.sha,
		head,
		"--",
		"apps/gbench/capture",
	).output.trim() !== "";
console.log(`restart: ${env.sha.slice(0, 8)} → ${head.slice(0, 8)}`);

console.log(
	`js bench: ${gbenchIn(prepared, "js", ["--stop"]).out.trim().split("\n")[0]}`,
);
if (hookChanged) {
	const before = prepared.processes["js-server"];
	if (before) killTree(before);
	// the env's dev home is the folder env.json lives in
	const js = await startJsStack(prepared.checkout, dirname(file), {
		detached: true,
	});
	const started = js.pids.at(-1) as number;
	prepared.processes["js-server"] = started;
	env.pids = [...env.pids.filter((pid) => pid !== before), started];
	console.log(
		`js server: the hook changed, restarted under gbench record (pid ${started})`,
	);
} else console.log("js server: the hook did not change, kept");
prepared.pages.js = pageIn(gbenchIn(prepared, "js", []).out);
console.log(
	`py bench: ${gbenchIn(prepared, "py", ["--stop"]).out.trim().split("\n")[0]}; dev:field starts it again`,
);
await waitForUrl(`http://127.0.0.1:${DEV_PORT}/`, 60_000);
// the page the py CLI joins, the one holding its records
prepared.pages.py =
	pageIn(gbenchIn(prepared, "py", []).out) || prepared.pages.py;
env.page = prepared.pages.py;
env.ports.page = Number(new URL(prepared.pages.py).port);
if (hookChanged)
	console.log(
		"py server: the hook changed: the Python example keeps the old hook until down and up",
	);
env.sha = head;
writeEnv(file, env);
console.log(
	`restart: done · js page ${prepared.pages.js}\nnext: bun verifier/env/health.ts --env ${file}`,
);
