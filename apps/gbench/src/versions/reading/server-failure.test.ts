// V8-7: the error line a server's log ends on is quoted as a clause of the not-ready line: no `;` of its own doubles the
// line's own.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	answeredErrorIn,
	installErrorIn,
	isItsOwnModule,
	lastErrorLineOf,
	missingModuleIn,
	saysPackageAbsent,
	serverEndOf,
	tooLongPathOf,
} from "./server-failure";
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

/** Whole logs of real servers and installs that failed, their folders renamed: `<language>-<what was wrong>`. */
const realLog = (name: string) =>
	join(import.meta.dir, "../fixtures", "logs", `${name}.txt`);

/** A checkout as the real ones were: the code under `src`, its packages named. */
function realCheckout(): string {
	const folder = mkdtempSync(join(tmpdir(), "gbench-real-checkout-"));
	mkdirSync(join(folder, "src"));
	writeFileSync(
		join(folder, "package.json"),
		JSON.stringify({ dependencies: { "@langchain/langgraph": "1" } }),
	);
	return folder;
}

test("V1-43: on real logs, a module missing is quoted as the error it is, and told the version's own from a package", () => {
	const folder = realCheckout();
	const missingIn = (name: string) => {
		const line = missingModuleIn(realLog(name))(true) ?? "";
		return [line, isItsOwnModule(line, [folder])] as const;
	};
	expect(missingIn("py-own")).toEqual([
		"ModuleNotFoundError: No module named 'src.interview.not_there'",
		true,
	]);
	expect(missingIn("py-package")).toEqual([
		"ModuleNotFoundError: No module named 'named_not_there'",
		false,
	]);
	const [own, isOwn] = missingIn("js-own");
	expect(own).toStartWith(
		"Error [ERR_MODULE_NOT_FOUND]: Cannot find module 'C:",
	);
	expect(isOwn).toBe(true);
	const [absent, isAbsentOwn] = missingIn("js-package");
	expect(absent).toStartWith(
		"Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'named-not-there-w2' imported from ",
	);
	expect(isAbsentOwn).toBe(true);
	for (const name of ["py-relative", "py-raise", "py-registry", "js-raise"])
		expect(missingModuleIn(realLog(name))(true)).toBeUndefined();
});

test("V1-50: on real logs, the cause is the error that ended it, never the server's or uv's last words", () => {
	expect(
		["py-relative", "py-raise", "py-registry", "js-raise"].map((name) =>
			lastErrorLineOf(realLog(name)),
		),
	).toEqual([
		"ImportError: attempted relative import with no known parent package",
		"ValueError: no such mode",
		"named-not-there-w2 was not found in the package registry",
		"Error: no such mode",
	]);
});

test("V1-51: on real logs, an install's error is the package its registry doesn't have", () => {
	const causes = ["js-registry-npm", "js-registry-yarn"].map((name) =>
		installErrorIn(realLog(name)),
	);
	expect(causes).toEqual([
		"npm error 404 Not Found - GET https://registry.npmjs.org/named-not-there-w2/-/named-not-there-w2-1.0.0.tgz - Not found",
		"error Error: https://registry.yarnpkg.com/named-not-there-w2: Not found",
	]);
	expect(causes.map((cause) => saysPackageAbsent(cause ?? ""))).toEqual([
		true,
		true,
	]);
	expect(
		new VersionNotReady("v1", `v1's install: ${causes[0]}; its log: x`)
			.errorName,
	).toBe("package not found");
});

test("why a server still up answered an error: the deepest cause its log gives since then, an older one left out", () => {
	const log = join(mkdtempSync(join(tmpdir(), "gbench-answered-")), "a.log");
	const before = "TypeError: an older run's\n";
	writeFileSync(
		log,
		`${before}Error: Failed to extract schema for "agent"\n    at getCachedStaticGraphSchema (load.mjs:93:19) {\n  [cause]: Error: Failed to find export "graph"\n      at error.js:3:1 {\n    code: 'X'\n  }\n}\ninfo:    ▪ --> GET /assistants/a/schemas 500 2s\n`,
	);
	expect(answeredErrorIn(log, before.length)).toBe(
		'Error: Failed to find export "graph"',
	);
	const python = "Traceback (most recent call last):\n";
	writeFileSync(
		log,
		`${before}${python}  File "graph.py", line 3, in state\npydantic.errors.PydanticInvalidForJsonSchema: no JSON schema for it\n`,
	);
	expect(answeredErrorIn(log, before.length)).toBe(
		"pydantic.errors.PydanticInvalidForJsonSchema: no JSON schema for it",
	);
	expect(answeredErrorIn(log, readFileSync(log).length)).toBeUndefined();
	expect(answeredErrorIn(undefined, 0)).toBeUndefined();
});

test("a Python module said missing that is there, at a path Windows opens only with long paths on, is told by its length", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-long-"));
	const site = join(folder, ".venv", "Lib", "site-packages");
	const deep = "d".repeat(Math.max(1, 250 - join(site, "pkg").length));
	mkdirSync(join(site, "pkg", deep), { recursive: true });
	const module = join(site, "pkg", deep, "models.py");
	writeFileSync(module, "");
	writeFileSync(join(site, "pkg", "short.py"), "");
	const missing = (name: string) =>
		tooLongPathOf(
			`ModuleNotFoundError: No module named '${name}'`,
			[folder],
			"win32",
		);
	expect(module.length).toBeGreaterThanOrEqual(260);
	expect(missing(`pkg.${deep}.models`)).toBe(module);
	// there at a path short enough, or not there at all: another cause
	expect(missing("pkg.short")).toBeUndefined();
	expect(missing(`pkg.${deep}.gone`)).toBeUndefined();
	expect(
		tooLongPathOf(
			`ModuleNotFoundError: No module named 'pkg.${deep}.models'`,
			[folder],
			"linux",
		),
	).toBeUndefined();
});

test("a server that ended says its cause, else the end of its log, never nothing", () => {
	expect(
		serverEndOf(logWith("starting\nAI_MODEL is not set in .env\n")),
	).toEqual({
		words: ": AI_MODEL is not set in .env",
		cause: "AI_MODEL is not set in .env",
	});
	expect(
		serverEndOf(logWith("# 12:00 serve\none\ntwo\nthree\nfour\n")).words,
	).toBe(", saying no error; its log ends: two · three · four");
	expect(serverEndOf(logWith("# 12:00 serve\n")).words).toBe(
		", and wrote nothing to its log",
	);
});

function logWith(text: string): string {
	const log = join(mkdtempSync(join(tmpdir(), "gbench-server-end-")), "s.log");
	writeFileSync(log, text);
	return log;
}
