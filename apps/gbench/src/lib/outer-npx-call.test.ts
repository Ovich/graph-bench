// gbench run as `npx --package <p> gbench`: npm exec's call never reaches what gbench starts (V3-8). The record app has
// its own case in capture/app-launch.test.ts; here the forgetting itself, the relay a version's install and server run
// under (Windows; elsewhere they start from the instance, the same entry), and the script host (a check's scripts).
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOGGED_VERB } from "./logged-command";
import { forgetOuterNpxCall } from "./outer-npx-call";
import { selfCommand } from "./self-command";

const OUTER_NPX = {
	npm_command: "exec",
	npm_config_package: "graph-bench-0.3.0.tgz",
	npm_config_call: "gbench",
};
const folder = mkdtempSync(join(tmpdir(), "gbench-outer-npx-"));
const SAYS_ENV =
	"[process.env.npm_config_package ?? 'no package', process.env.npm_config_call ?? 'no call', process.env.npm_command].join(' | ')";

test("the call forgotten in any case the names come in; npm_command and the rest kept", () => {
	const env: NodeJS.ProcessEnv = {
		...OUTER_NPX,
		NPM_CONFIG_PACKAGE: "x",
		Npm_Config_Call: "y",
		npm_config_yes: "true",
		PATH: "p",
	};
	forgetOuterNpxCall(env);
	expect(env).toEqual({
		npm_command: "exec",
		npm_config_yes: "true",
		PATH: "p",
	});
});

test("a version's install or server, run by the relay, starts without it", () => {
	const log = join(folder, "v1.log");
	writeFileSync(log, "");
	const [self, ...args] = selfCommand();
	const ran = spawnSync(
		self as string,
		[...args, LOGGED_VERB, log, `bun -e "console.log(${SAYS_ENV})"`],
		{
			cwd: folder,
			env: { ...process.env, ...OUTER_NPX },
			encoding: "utf8",
			windowsHide: true,
			timeout: 60_000,
		},
	);
	expect(ran.status).toBe(0);
	expect(readFileSync(log, "utf8")).toContain("no package | no call | exec");
}, 60_000);

test("a check's script, run by the script host, sees none of it", () => {
	// the bench a process of its own, started as `npx --package` starts gbench: its host inherits what it was given
	const script = join(folder, "env.mjs");
	writeFileSync(script, `export default () => ${SAYS_ENV};`);
	const bench = join(folder, "bench.ts");
	writeFileSync(
		bench,
		`import { runScript } from ${JSON.stringify(join(import.meta.dir, "check-scripts.ts"))};
import { selfCommand } from ${JSON.stringify(join(import.meta.dir, "self-command.ts"))};
const input = { nodes: [{ node: "n", output: "o" }], sources: null, arg: "", wanted: "*" };
console.log(JSON.stringify(runScript(${JSON.stringify(script)}, [input], selfCommand())));`,
	);
	const ran = spawnSync(process.execPath, ["--no-env-file", bench], {
		env: { ...process.env, ...OUTER_NPX },
		encoding: "utf8",
		windowsHide: true,
		timeout: 30_000,
	});
	expect(JSON.parse(ran.stdout)).toEqual({
		answers: ["no package | no call | exec"],
	});
}, 30_000);
