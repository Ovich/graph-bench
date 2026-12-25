// An example in a folder of its own for each server that serves it: the Agent Server keeps its threads and runs in
// `.langgraph_api` of the folder it runs in, so two servers in one folder rewrite each other's, and a server begins on
// what the last run left. Its packages are the example's own, linked.
import {
	cpSync,
	existsSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const examples = resolve(import.meta.dirname, "../examples");
/** An example's installed packages, linked, never copied. */
const PACKAGES = ["node_modules", ".venv"];
/** What a server or a build left in the example's own folder. */
const LEFT_THERE = new Set([...PACKAGES, ".langgraph_api", "__pycache__"]);

/**
 * `examples/<name>` copied into a scratch folder, removed when this process ends; that folder.
 * @param {string} name
 * @returns {string}
 */
export function exampleCopy(name) {
	const from = join(examples, name);
	const folder = mkdtempSync(join(tmpdir(), `gbx-${name}-`));
	cpSync(from, folder, {
		recursive: true,
		filter: (path) => !LEFT_THERE.has(basename(path)),
	});
	const links = PACKAGES.filter((each) => existsSync(join(from, each)));
	for (const each of links)
		symlinkSync(join(from, each), join(folder, each), "junction");
	process.once("exit", () => {
		try {
			// each link first, by itself: a removal must never reach the packages it points to
			for (const each of links) unlinkSync(join(folder, each));
			rmSync(folder, { recursive: true, force: true });
		} catch {
			// a file a stopped server still holds (Windows): the temp folder's own clean-up takes it
		}
	});
	return folder;
}
