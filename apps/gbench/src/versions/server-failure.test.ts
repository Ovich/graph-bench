// V8-7: the error line a server's log ends on is quoted as a clause of the not-ready line: no `;` of its own doubles the
// line's own.
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isItsOwnModule, lastErrorLineOf } from "./server-failure";
import { VersionNotReady } from "./version-refused";

test("V8-7: a source line ending on `;` is quoted without it", () => {
	const log = join(
		mkdtempSync(join(tmpdir(), "gbench-server-failure-")),
		"v8.log",
	);
	writeFileSync(
		log,
		'# 08:35 node server.js\n    throw new Error("v8 load crash on purpose");\n',
	);
	expect(lastErrorLineOf(log)).toBe(
		'throw new Error("v8 load crash on purpose")',
	);
});

test("V9-3: a code frame around the error is left out: the error line is quoted alone", () => {
	const log = join(
		mkdtempSync(join(tmpdir(), "gbench-server-failure-")),
		"v9.log",
	);
	writeFileSync(
		log,
		[
			"# 08:35 node server.js",
			"Error: v9 load crash on purpose",
			'> 1 | throw new Error("v9 load crash on purpose");',
			"    |       ^",
			"  2 | export const graph = 1;",
			"",
		].join("\n"),
	);
	expect(lastErrorLineOf(log)).toBe("Error: v9 load crash on purpose");
});

test("V9-3: where only a code frame says the error, its marked line is quoted without its gutter", () => {
	const log = join(
		mkdtempSync(join(tmpdir(), "gbench-server-failure-")),
		"v9-frame-only.log",
	);
	writeFileSync(
		log,
		'# 08:35 node server.js\n> 1 | throw new Error("v9 load crash on purpose");\n    |       ^\nserver ended\n',
	);
	expect(lastErrorLineOf(log)).toBe(
		'throw new Error("v9 load crash on purpose")',
	);
});

test("V1-43: a module of the version's own is its code's to put right; a package it names, an install may bring", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-own-module-"));
	writeFileSync(join(folder, "agent.py"), "");
	const isOwn = (line: string) => isItsOwnModule(line, [folder]);
	expect(isOwn("Error: Cannot find module './nowhere.js'")).toBe(true);
	expect(
		isOwn(`Error: Cannot find module '${join(folder, "nowhere.js")}'`),
	).toBe(true);
	expect(isOwn("ModuleNotFoundError: No module named 'agent.nodes'")).toBe(
		true,
	);
	expect(isOwn("ModuleNotFoundError: No module named 'yaml'")).toBe(false);
	// no package.json says what it installs
	expect(isOwn("Error: Cannot find package 'zod' imported from x")).toBe(false);
	writeFileSync(
		join(folder, "package.json"),
		JSON.stringify({ dependencies: { zod: "4", "@langchain/core": "1" } }),
	);
	expect(isOwn("Error: Cannot find package 'zod' imported from x")).toBe(false);
	expect(isOwn("Error: Cannot find package '@langchain/core/messages'")).toBe(
		false,
	);
	expect(isOwn("Error: Cannot find package 'zodd' imported from x")).toBe(true);
	expect(
		isOwn(`Error: Cannot find module '${join(folder, "node_modules", "zod")}'`),
	).toBe(false);
});

test("V1-43: why a server didn't start, in a word; the line that tries again after what to do first", () => {
	const wordOf = (said: string) =>
		new VersionNotReady(
			"v1",
			`v1 not ready: ${said}; its log: C:/logs/OSError.log`,
		).errorName;
	expect(wordOf("Error: Cannot find module './nowhere.js'")).toBe(
		"module not found",
	);
	expect(wordOf("ModuleNotFoundError: No module named 'x'")).toBe(
		"ModuleNotFoundError",
	);
	expect(wordOf("Error [ERR_UNKNOWN_FILE_EXTENSION]: Unknown")).toBe(
		"ERR_UNKNOWN_FILE_EXTENSION",
	);
	expect(wordOf("Error: boom")).toBeUndefined();
	expect(
		new VersionNotReady("v1", "", ["another install"]).nextBefore(
			"gbench try v1",
		),
	).toEqual(["another install", "gbench try v1"]);
});
