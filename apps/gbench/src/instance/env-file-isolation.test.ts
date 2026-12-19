// The project's .env is its server's, never gbench's (F2): what gbench starts from a folder holding one inherits none of
// it, and all of what the caller's shell really set. Run from source as the dev shims run it, and on the built binary
// when GBENCH_BIN names one.
import { afterAll, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { git, scratchRepository } from "../lib/git-fixture";

const entry = join(import.meta.dir, "..", "main.ts");
const fixtures = join(import.meta.dir, "..", "versions", "fixtures").replaceAll(
	"\\",
	"/",
);
const binary = process.env.GBENCH_BIN && resolve(process.env.GBENCH_BIN);
const stops: (() => void)[] = [];
afterAll(() => {
	for (const stop of stops) stop();
}, 60_000);

/** A graph's subfolder whose .env breaks any Node started elsewhere, and whose install writes what it inherited. */
function project() {
	const { scratch, main } = scratchRepository();
	const graph = join(main, "packages", "graph");
	writeFileSync(
		join(main, "install.mjs"),
		'import { writeFileSync } from "node:fs"; writeFileSync("inherited.json", JSON.stringify([process.env.PLANTED ?? null, process.env.NODE_OPTIONS ?? null, process.env.CALLER ?? null]));\n',
	);
	writeFileSync(
		join(main, "gbench.json"),
		JSON.stringify({
			versions: {
				install: "node install.mjs",
				serve: `"${process.execPath.replaceAll("\\", "/")}" "${fixtures}/fake-agent-server.ts" {port}`,
			},
		}),
	);
	git(main, "add", ".");
	git(main, "commit", "-qm", "config");
	writeFileSync(
		join(graph, ".env"),
		"PLANTED=from-the-env-file\nNODE_OPTIONS=--import ./hooks/register.mjs\nGBENCH_ANTHROPIC_API_KEY=planted-not-a-key\n",
	);
	const home = join(scratch, "home");
	const run = (program: string[], ...args: string[]) => {
		const environment: Record<string, string | undefined> = {
			...process.env,
			HOME: scratch,
			USERPROFILE: scratch,
			GBENCH_HOME: home,
			GBENCH_NO_HUB: "1",
			GBENCH_NO_DISCOVER: "1",
			CALLER: "set-in-the-shell",
		};
		for (const name of [
			"NODE_OPTIONS",
			"PLANTED",
			"GBENCH_ANTHROPIC_API_KEY",
			"ANTHROPIC_API_KEY",
		])
			delete environment[name];
		const ran = Bun.spawnSync([...program, ...args], {
			cwd: graph,
			env: environment,
			windowsHide: true,
		});
		return {
			out: ran.stdout.toString(),
			text: `${ran.stdout}${ran.stderr}`,
			exit: ran.exitCode,
		};
	};
	return { run };
}

for (const [name, program] of [
	["from source", ["bun", "--no-env-file", entry]],
	...(binary ? [["the built binary", [binary]] as const] : []),
] as [string, string[]][])
	test(`${name}: a version's install and server inherit nothing of the .env beside the caller, all of the shell's own`, () => {
		const { run } = project();
		stops.push(() => {
			run(program, "version", "stop", "--all");
			run(program, "--stop");
		});
		const pinned = run(program, "version", "pin", "HEAD", "--json");
		expect(pinned.exit, pinned.text).toBe(0);
		const { worktree } = JSON.parse(pinned.out).data.version as {
			worktree: string;
		};
		expect(
			JSON.parse(readFileSync(join(worktree, "inherited.json"), "utf8")),
		).toEqual([null, null, "set-in-the-shell"]);
		// a lab's key is the shell's alone: one in the project's .env is not found
		expect(run(program).text).toContain(
			"lab sends: off · no GBENCH_ANTHROPIC_API_KEY in this shell",
		);
	}, 90_000);

test("from source without the flag, where bun already read the .env: refused with the line to run, nothing started", () => {
	const { run } = project();
	const refused = run(["bun", entry], "record", "on");
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain(`bun --no-env-file ${entry} record on`);
});
