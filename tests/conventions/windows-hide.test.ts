// The spawn convention's guard (experience-fixes#D24): on Windows, a console child of a process with no console of its
// own opens a visible window; every spawn in the repository passes `windowsHide: true` so none does.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const repoRoot = resolve(import.meta.dir, "../..");
const scannedFolders = ["apps", "packages", "tests", "probes", "release"];
const skippedFolders = new Set(["node_modules", "examples", "dist"]);
const scannedFilePattern = /\.(ts|tsx|mjs|js)$/;
const thisGuard = resolve(import.meta.path);

// Bun's spawn and Node's child_process launchers; a method call (`.exec(` of a RegExp) is not one.
const spawnCallPattern =
	/(?:\bBun\.(?:spawnSync|spawn)|(?<![.\w])(?:spawnSync|spawn|execFileSync|execFile|execSync|exec|fork))\s*\(/g;

function scannedFilesUnder(folder: string): string[] {
	let entries: string[];
	try {
		entries = readdirSync(folder);
	} catch {
		return [];
	}
	return entries.flatMap((entry) => {
		if (skippedFolders.has(entry)) return [];
		const path = join(folder, entry);
		if (statSync(path).isDirectory()) return scannedFilesUnder(path);
		return scannedFilePattern.test(entry) ? [path] : [];
	});
}

/** The call's text from its opening parenthesis to the matching close; strings are not parsed (a plain scan, D24). */
function callTextFrom(source: string, openParen: number): string {
	let depth = 0;
	for (let at = openParen; at < source.length; at++) {
		if (source[at] === "(") depth++;
		else if (source[at] === ")" && --depth === 0)
			return source.slice(openParen, at + 1);
	}
	return source.slice(openParen);
}

function lineOf(source: string, offset: number): number {
	return source.slice(0, offset).split("\n").length;
}

function spawnsWithoutWindowsHide(path: string): string[] {
	const source = readFileSync(path, "utf8");
	const where = relative(repoRoot, path).split(sep).join("/");
	return [...source.matchAll(spawnCallPattern)].flatMap((call) => {
		const openParen = call.index + call[0].length - 1;
		return callTextFrom(source, openParen).includes("windowsHide")
			? []
			: [`${where}:${lineOf(source, call.index)}`];
	});
}

test("every spawn in the repository hides its window (D24)", () => {
	const offenders = scannedFolders
		.flatMap((folder) => scannedFilesUnder(join(repoRoot, folder)))
		.filter((path) => resolve(path) !== thisGuard)
		.flatMap(spawnsWithoutWindowsHide);
	expect(offenders).toEqual([]);
});
