// tools/example-copy.mjs: two servers of one example never share a folder, and a copy's removal leaves its packages.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const example = join(root, "examples/js-graph");

test("each copy is a folder of its own with no server's state, gone when its process ends, the example's packages kept", () => {
	const packagesOf = () =>
		existsSync(join(example, "node_modules"))
			? readdirSync(join(example, "node_modules")).length
			: 0;
	const before = packagesOf();
	const ran = spawnSync(
		process.execPath,
		[
			"-e",
			`const { exampleCopy } = await import(${JSON.stringify(join(root, "tools/example-copy.mjs"))});
const { existsSync, mkdirSync } = await import("node:fs");
const folders = [exampleCopy("js-graph"), exampleCopy("js-graph")];
mkdirSync(folders[0] + "/.langgraph_api");
console.log(JSON.stringify(folders.map((folder) => ({ folder, isWhole: existsSync(folder + "/langgraph.json"), hasState: existsSync(folder + "/.langgraph_api") }))));`,
		],
		{ cwd: root, encoding: "utf8", windowsHide: true, timeout: 60_000 },
	);
	const [first, second] = JSON.parse(ran.stdout) as {
		folder: string;
		isWhole: boolean;
		hasState: boolean;
	}[];
	expect(first?.folder).not.toBe(second?.folder);
	expect([first?.isWhole, second?.isWhole]).toEqual([true, true]);
	expect([first?.hasState, second?.hasState]).toEqual([true, false]);
	expect(existsSync(first?.folder ?? "")).toBe(false);
	expect(packagesOf()).toBe(before);
}, 60_000);
