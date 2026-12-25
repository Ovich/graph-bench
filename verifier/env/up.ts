// bun verifier/env/up.ts --out <dir> [--fixtures all|<scenario>,…]: the prepared environment (verifier-kit "The two
// environments"). `dev:field --examples` in a home under <dir> (the page on 2190, py-graph on 2193, the stand-in on 2194),
// the JS stack (js-graph under `gbench record` on 2196, its store seeded), then the feeds, every one by default. It all
// outlives this call; env.json under <dir> lists what it started, its pages and the fixtures by name. Keys unset, $0.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync } from "node:fs";
import { join, resolve } from "node:path";
import { git } from "../../apps/gbench/src/lib/git";
import {
	DEV_PORT,
	EXAMPLES_PORTS,
	JS_STACK_PORTS,
} from "../../tools/dev-field/config";
import { devHomeEnv, removeHome } from "../../tools/dev-field/examples-mode";
import { readFixtures } from "../../tools/dev-field/feed";
import { jsInputsFolderOf } from "../../tools/dev-field/js-feeds";
import { jsProjectOf, startJsStack } from "../../tools/dev-field/js-stack";
import { waitForUrl } from "../../tools/dev-field/supervisor";
import { removeRealKeyFromThisProcess } from "../../tools/real-key.mjs";
import { type EnvJson, NEVER_TOUCH, readEnv, writeEnv } from "./env-json";
import {
	answers,
	flagOf,
	gbenchIn,
	isAlive,
	keylessShell,
	pageIn,
	repoOf,
} from "./prepared";

const asked = flagOf(process.argv, "out");
if (!asked) {
	console.error("up: --out <dir> names the env's folder (a short temp path)");
	process.exit(2);
}
const out = resolve(asked);
const envFile = join(out, "env.json");
if (existsSync(envFile)) {
	const held = readEnv(envFile);
	if (held.pids.some(isAlive)) {
		console.error(
			`up: ${envFile} still runs (pids ${held.pids.join(", ")}): bun verifier/env/down.ts --env ${envFile} first`,
		);
		process.exit(2);
	}
}
for (const port of [
	DEV_PORT,
	...Object.values(EXAMPLES_PORTS),
	JS_STACK_PORTS.js,
])
	if (await answers(`http://127.0.0.1:${port}/`)) {
		console.error(
			`up: port ${port} is taken; the env starts nothing on another's port`,
		);
		process.exit(2);
	}

// nothing the env starts reads a real key (T142), nor the shell's home
removeRealKeyFromThisProcess();
delete process.env.GBENCH_HOME;
const repo = repoOf();
removeHome(out);
const logs = join(out, "logs");
mkdirSync(logs, { recursive: true });
const shellEnv = devHomeEnv(out);
const shell = keylessShell();

console.log("up: dev:field --examples …");
const examplesLog = openSync(join(logs, "examples.log"), "w");
const examples = spawn(
	process.execPath,
	["tools/dev-field/dev.ts", "--examples", "--no-open", "--home", out],
	{
		cwd: repo,
		env: shell,
		stdio: ["ignore", examplesLog, examplesLog],
		windowsHide: true,
		detached: true,
	},
);
examples.unref();
const pids = [examples.pid as number];
await waitForUrl(`http://127.0.0.1:${DEV_PORT}/`, 120_000);
await waitForUrl(`http://127.0.0.1:${EXAMPLES_PORTS.py}/ok`, 180_000);
console.log("up: the JS stack …");
const js = await startJsStack(repo, out, { detached: true });
pids.push(...js.pids);
const pyProject = join(repo, "examples", "py-graph");
const prepared = {
	checkout: repo,
	projects: { py: pyProject, js: jsProjectOf(out) },
	pages: { py: `http://127.0.0.1:${DEV_PORT}/`, js: "" },
	shellEnv,
	inputs: jsInputsFolderOf(out),
	processes: {
		examples: examples.pid as number,
		"js-server": js.pids.at(-1) as number,
	},
	logs,
};
// the dev field attaches the Python server once both answer; attached here too, so the feeds never race it
gbenchIn(prepared, "py", ["attach", `http://127.0.0.1:${EXAMPLES_PORTS.py}`]);

const scenarios = (flagOf(process.argv, "fixtures") ?? "all").split(",");
let fed = 0;
for (const scenario of scenarios) {
	console.log(`up: feed ${scenario} …`);
	const feed = Bun.spawnSync(
		[
			process.execPath,
			"tools/dev-field/dev.ts",
			"feed",
			scenario,
			"--home",
			out,
		],
		{
			cwd: repo,
			env: shell,
			stdout: "inherit",
			stderr: "inherit",
			windowsHide: true,
		},
	);
	if (feed.exitCode !== 0) fed++;
}
prepared.pages.js = pageIn(gbenchIn(prepared, "js", []).out);
// the page the py CLI joins, the one holding its records (dev:field's 2190 may front another instance)
prepared.pages.py =
	pageIn(gbenchIn(prepared, "py", []).out) || prepared.pages.py;

const fixtures: EnvJson["fixtures"] = { runs: {}, experiments: {}, labs: {} };
for (const [name, { address }] of Object.entries(readFixtures(out))) {
	if (name.startsWith("exp-")) fixtures.experiments[name] = address;
	else if (name === "lab") fixtures.labs[name] = address;
	else fixtures.runs[name] = address;
}
const env: EnvJson = {
	kind: "prepared",
	sha: git(repo, "rev-parse", "HEAD").output.trim(),
	home: shellEnv.GBENCH_HOME,
	gbench: `${Object.entries(shellEnv)
		.map(([name, value]) => `${name}='${value}'`)
		.join(
			" ",
		)} bun --no-env-file '${join(repo, "apps", "gbench", "src", "main.ts")}'`,
	page: prepared.pages.py,
	ports: {
		page: Number(new URL(prepared.pages.py).port),
		js: JS_STACK_PORTS.js,
		py: EXAMPLES_PORTS.py,
		app: 0,
		stub: EXAMPLES_PORTS.stub,
	},
	pids,
	fixtures,
	never_touch: NEVER_TOUCH,
	prepared,
};
writeEnv(envFile, env);
console.log(
	`up: ${envFile}${fed ? ` · ${fed} feed(s) had a step fail: see above` : ""}\nnext: bun verifier/env/health.ts --env ${envFile}`,
);
process.exit(fed ? 1 : 0);
