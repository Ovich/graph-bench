// The npm build defines process.env.NODE_ENV as "production" (release/npm/pack.ts): a read of it in the bench's code is
// the build's value, never the shell's, so it would refuse or allow by the build alone (V1-33). Read Bun.env instead.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const source = resolve(import.meta.dir, "../../apps/gbench/src");

const filesUnder = (folder: string): string[] =>
	readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
		const path = join(folder, entry.name);
		if (entry.isDirectory()) return filesUnder(path);
		return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)
			? [path]
			: [];
	});

test("no bench code reads the NODE_ENV the npm build inlines", () => {
	const readers = filesUnder(source).filter((path) =>
		/process\.env\.NODE_ENV/.test(readFileSync(path, "utf8")),
	);
	expect(readers).toEqual([]);
});
