// V8-7: the error line a server's log ends on is quoted as a clause of the not-ready line: no `;` of its own doubles the
// line's own.
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lastErrorLineOf } from "./server-failure";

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
			'Error: v9 load crash on purpose',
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
