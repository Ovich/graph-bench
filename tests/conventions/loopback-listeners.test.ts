// Every listener binds loopback only (node-replay FIX11): a server or probe on every interface makes Windows ask the
// person to allow public network access. `Bun.serve` and `Bun.listen` name a loopback `hostname`; a `.listen(…)` names
// a loopback host. A justified exception carries `loopback-guard: <why>` on the line before it.

import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gitEnvironment } from "../../apps/gbench/src/lib/git-environment";

const repoRoot = resolve(import.meta.dir, "../..");
// a record's lifeline (capture/app-launch.ts) is a named pipe or a unix socket: local by nature, no interface at all
const LOOPBACK =
	/["'`](127\.0\.0\.1|localhost|::1)["'`]|LOOPBACK|recordLifelinePath\(/;
const EXCEPTION = "loopback-guard:";
/** How far into a call its host is looked for. */
const CALL_REACH = 160;

/** The repository's sources and tests that can listen, as git lists them. */
function sourceFiles(): string[] {
	const listed = spawnSync(
		"git",
		["-C", repoRoot, "ls-files", "*.ts", "*.tsx", "*.mjs", "*.js", "*.cjs"],
		{ encoding: "utf8", env: gitEnvironment(), windowsHide: true },
	);
	return listed.stdout
		.split("\n")
		.filter((path) => path && !path.includes("node_modules"))
		.map((path) => join(repoRoot, path));
}

/** Each listener call in a file whose host is not loopback: its line. */
function openListeners(path: string): string[] {
	const text = readFileSync(path, "utf8");
	const found: string[] = [];
	for (const match of text.matchAll(/Bun\.(serve|listen)\(|\.listen\(/g)) {
		const at = match.index ?? 0;
		const lineStart = text.lastIndexOf("\n", at) + 1;
		const before = text.slice(
			text.lastIndexOf("\n", lineStart - 2) + 1,
			lineStart,
		);
		if (before.includes(EXCEPTION)) continue;
		if (LOOPBACK.test(text.slice(at, at + CALL_REACH))) continue;
		const line = text.slice(0, at).split("\n").length;
		found.push(`${path.slice(repoRoot.length + 1)}:${line}`);
	}
	return found;
}

test("every Bun.serve, Bun.listen and .listen binds loopback only", () => {
	const self = resolve(import.meta.path);
	const open = sourceFiles()
		.filter((path) => resolve(path) !== self)
		.flatMap(openListeners);
	expect(open).toEqual([]);
});
