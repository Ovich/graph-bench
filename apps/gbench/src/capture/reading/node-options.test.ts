// An env file's loaders found from its langgraph.json folder (T44), whatever folder the process starts in.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { withLoadersFrom } from "./node-options";

/** The client's shape: the loader in apps/api/dev, the env file in packages/graph-server; a package loader beside it. */
function repository() {
	const root = realpathSync.native(
		mkdtempSync(join(tmpdir(), "gbench-loaders-")),
	);
	const loader = join(root, "apps", "api", "dev", "text-import.mjs");
	mkdirSync(join(root, "apps", "api", "dev"), { recursive: true });
	writeFileSync(loader, "");
	const server = join(root, "packages", "graph-server");
	const packaged = join(server, "node_modules", "text-loader");
	mkdirSync(packaged, { recursive: true });
	writeFileSync(
		join(packaged, "package.json"),
		JSON.stringify({ name: "text-loader", main: "index.js" }),
	);
	writeFileSync(join(packaged, "index.js"), "");
	return { loader, server, packagedFile: join(packaged, "index.js") };
}

test("a relative --import, either spelling, is the file URL of the file from the langgraph.json folder; a --require its path", () => {
	const { loader, server } = repository();
	const url = pathToFileURL(loader).href;
	expect(
		withLoadersFrom(
			"--max-old-space-size=512 --import=../../apps/api/dev/text-import.mjs",
			server,
		),
	).toBe(`--max-old-space-size=512 --import "${url}"`);
	expect(
		withLoadersFrom('--import "../../apps/api/dev/text-import.mjs"', server),
	).toBe(`--import "${url}"`);
	expect(withLoadersFrom("-r ../../apps/api/dev/text-import.mjs", server)).toBe(
		`-r "${loader.replaceAll("\\", "/")}"`,
	);
});

test("a bare name is the file the package resolves to from that folder; an absolute one is left as written", () => {
	const { server, packagedFile } = repository();
	expect(withLoadersFrom("--import text-loader", server)).toBe(
		`--import "${pathToFileURL(packagedFile).href}"`,
	);
	const absolute = '--import "file:///C:/h/capture.mjs" --require node:fs';
	expect(withLoadersFrom(absolute, server)).toBe(absolute);
});

test("a loader not there is refused, naming the flag and the folder it was looked for from", () => {
	const { server } = repository();
	expect(() => withLoadersFrom("--import=./missing.mjs", server)).toThrow(
		`--import ./missing.mjs not found from ${server}`,
	);
	expect(() => withLoadersFrom("--loader no-such-package", server)).toThrow(
		`--loader no-such-package not found from ${server}`,
	);
});
