// A project's script and the files of the project it imports: what it answers changes with any of them.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";

/** The script, then the files it imports by a path and those they import, each once; none where there is no file. */
export function scriptFiles(
	file: string,
	met: Set<string> = new Set(),
): Set<string> {
	if (met.has(file) || !existsSync(file) || !statSync(file).isFile())
		return met;
	met.add(file);
	const [, kind] = /\.[cm]?([jt]sx?)$/.exec(file) ?? [];
	if (kind)
		for (const path of importsIn(readFileSync(file, "utf8"), kind))
			if (/^\.{1,2}\//.test(path))
				scriptFiles(importedAt(path, dirname(file)), met);
	return met;
}

/** The file an import finds, as the script's own run does: `../shared/words` is `words.mjs`, or a folder's index. */
function importedAt(path: string, folder: string): string {
	try {
		return Bun.resolveSync(path, folder);
	} catch {
		return resolve(folder, path);
	}
}

/** One that doesn't parse imports nothing yet: running it says what is wrong. */
function importsIn(code: string, kind: string): string[] {
	try {
		return new Bun.Transpiler({ loader: kind as "js" | "jsx" | "ts" | "tsx" })
			.scanImports(code)
			.map(({ path }) => path);
	} catch {
		return [];
	}
}

/** The bytes of them all in one word; one that imports nothing of the project is told by its own bytes alone. */
export function scriptHash(file: string): string | undefined {
	const files = [...scriptFiles(file)];
	if (!files.length) return undefined;
	const hash = createHash("sha256");
	for (const each of files) hash.update(readFileSync(each));
	return hash.digest("hex");
}
