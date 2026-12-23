// The page moves for two meanings only (the person's rule, 0.3.0): reading, the one loader (lib/loading), while a pane
// waits for its data; live, the one pulse (lib/pulse), for what runs now. No other keyframes, no other animation.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const repoRoot = resolve(import.meta.dir, "../..");
const pageFolder = join(repoRoot, "apps", "page", "src");
const motionHomes = ["lib/loading/loading.css", "lib/pulse/pulse.css"];

function sheetsUnder(folder: string): string[] {
	return readdirSync(folder).flatMap((entry) => {
		const path = join(folder, entry);
		if (statSync(path).isDirectory()) return sheetsUnder(path);
		return entry.endsWith(".css") ? [path] : [];
	});
}

const sheets = sheetsUnder(pageFolder).map((path) => ({
	at: relative(pageFolder, path).replaceAll("\\", "/"),
	text: readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
}));

test("only the loader's and the pulse's sheets define keyframes", () => {
	expect(sheets.length).toBeGreaterThan(10);
	const defining = sheets
		.filter((sheet) => /@keyframes\b/.test(sheet.text))
		.map((sheet) => sheet.at)
		.sort();
	expect(defining).toEqual(motionHomes);
});

test("no other sheet runs an animation", () => {
	const animating = sheets
		.filter((sheet) => !motionHomes.includes(sheet.at))
		.flatMap((sheet) =>
			[...sheet.text.matchAll(/\banimation(?:-name)?\s*:\s*([^;]+);/g)]
				.map((found) => found[1]?.trim())
				.filter((value) => value !== "none")
				.map((value) => `${sheet.at}: ${value}`),
		);
	expect(animating).toEqual([]);
});

test("each motion home stops its motion under reduced motion", () => {
	for (const home of motionHomes) {
		const sheet = sheets.find((each) => each.at === home);
		expect(sheet?.text).toContain("@media (prefers-reduced-motion: reduce)");
	}
});
