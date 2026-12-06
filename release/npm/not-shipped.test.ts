import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..", "..");
const sourcesUnder = (folder: string): string[] =>
	readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
		const path = join(folder, entry.name);
		if (entry.isDirectory())
			return entry.name === "node_modules" ? [] : sourcesUnder(path);
		return /\.(ts|tsx|mjs|cjs)$/.test(entry.name) ? [path] : [];
	});

test("the npm packages stage only the binaries, the launcher, the hook sources and the licence: never examples/ or tools/", () => {
	const pack = readFileSync(join(import.meta.dir, "pack.ts"), "utf8");
	expect(pack).not.toMatch(/examples|dev-field|["`'/]tools["`'/]/);
	expect(pack).toContain('files: ["bin"]');
});

test("nothing the gbench binary compiles reaches the dev tooling or the examples", () => {
	const reaching = [
		...sourcesUnder(join(root, "apps", "gbench", "src")),
		...sourcesUnder(join(root, "packages")),
	].filter((file) =>
		/from "[^"]*(\/tools\/|dev-field|\/examples\/)/.test(
			readFileSync(file, "utf8"),
		),
	);
	expect(reaching).toEqual([]);
});
