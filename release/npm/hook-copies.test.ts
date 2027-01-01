// The launcher package carries the capture hooks as readable copies, the same bytes as the sources the binary embeds
// (capture-hook#D19); the release notes' checksums are in the `sha256sum` format.
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checksumLines, sha256Of } from "./checksums";
import {
	copyHookSources,
	HOOK_SOURCE_FOLDER,
	HOOK_SOURCES,
} from "./hook-copies";

test("each hook is copied into the package byte for byte", () => {
	const packageFolder = mkdtempSync(join(tmpdir(), "gbench-pack-"));
	copyHookSources(packageFolder);
	for (const source of HOOK_SOURCES) {
		const copy = readFileSync(join(packageFolder, source));
		const original = readFileSync(join(HOOK_SOURCE_FOLDER, source));
		expect(copy.equals(original)).toBe(true);
		expect(copy.length).toBeGreaterThan(0);
	}
});

test("T102b: the package copies every hook the binary embeds and writes (reading/hook-build.ts), none missed, none extra", () => {
	const embedder = readFileSync(
		join(HOOK_SOURCE_FOLDER, "src/capture/reading/hook-build.ts"),
		"utf8",
	);
	const embedded = [
		...embedder.matchAll(/from "\.\.\/\.\.\/\.\.\/(capture\/[^"]+)" with \{/g),
	].map(([, path]) => String(path));
	expect(embedded.length).toBeGreaterThan(0);
	expect([...HOOK_SOURCES].sort() as string[]).toEqual(embedded.sort());
});

test("the checksum lines are `sha256sum` lines a person can check a binary against", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-sum-"));
	const file = join(folder, "gbench");
	writeFileSync(file, "abc");
	const known =
		"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
	expect(sha256Of(file)).toBe(known);
	expect(
		checksumLines([
			{
				platform: "linux-x64",
				pkg: "@graph-bench/linux-x64",
				file: "gbench",
				sha256: known,
			},
		]),
	).toBe(`${known}  @graph-bench/linux-x64/bin/gbench\n`);
});
