// gbench.json all optional (node-replay#D18): absent or partial, the defaults; the serve command from langgraph.json
// and the files beside it; the env file langgraph.json names copied when the main checkout holds it.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	benchFilesFolderOf,
	copyPathsOf,
	projectPlaceOf,
	serveCommandOf,
} from "./project-config";

const root = mkdtempSync(join(tmpdir(), "gbench-project-config-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** A repository folder (a `.git` folder stops the walk) holding these files. */
function repoWith(name: string, files: Record<string, string>): string {
	const repo = join(root, name);
	mkdirSync(join(repo, ".git"), { recursive: true });
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(join(repo, path, ".."), { recursive: true });
		writeFileSync(join(repo, path), text);
	}
	return repo;
}

const pyGraph = JSON.stringify({
	graphs: { agent: "./src/agent/graph.py:graph" },
	env: ".env",
});
const jsGraph = JSON.stringify({
	node_version: "20",
	graphs: { agent: "./src/agent/graph.ts:graph" },
});

test("no gbench.json: nothing installed, no copy but the env file langgraph.json names, nothing required", () => {
	const repo = repoWith("absent", {
		"langgraph.json": pyGraph,
		".env": "KEY=never-read",
	});
	const place = projectPlaceOf(repo);
	expect(place.config).toEqual({ versions: {} });
	expect(place.file).toBeUndefined();
	expect(copyPathsOf(place.config, place.folder)).toEqual([".env"]);
	const noEnv = repoWith("absent-no-env", { "langgraph.json": pyGraph });
	expect(copyPathsOf(projectPlaceOf(noEnv).config, noEnv)).toEqual([]);
});

test("a partial gbench.json: what it names, the defaults for the rest", () => {
	const repo = repoWith("partial", {
		"langgraph.json": jsGraph,
		"gbench.json": JSON.stringify({ versions: { install: "npm ci" } }),
	});
	const { config } = projectPlaceOf(repo);
	expect(config.versions).toEqual({ install: "npm ci" });
	expect(serveCommandOf(config, repo)).toBe(
		"npx @langchain/langgraph-cli dev --no-browser --no-reload --host localhost --port {port}",
	);
	expect(serveCommandOf({ versions: { serve: "my-serve {port}" } }, repo)).toBe(
		"my-serve {port}",
	);
	// T29: a configured LangGraph dev runs without its file watcher; one that says --no-reload is left as written
	expect(
		serveCommandOf(
			{
				versions: {
					serve:
						"pnpm --filter graph exec langgraphjs dev --no-browser --port {port}",
				},
			},
			repo,
		),
	).toBe(
		"pnpm --filter graph exec langgraphjs dev --no-reload --no-browser --port {port}",
	);
	const quiet = 'cd "a" && uv run langgraph dev --port {port} --no-reload';
	expect(serveCommandOf({ versions: { serve: quiet } }, repo)).toBe(quiet);
	expect(() =>
		projectPlaceOf(
			repoWith("no-port", {
				"gbench.json": JSON.stringify({ versions: { serve: "x" } }),
			}),
		),
	).toThrow("holding {port}");
});

test("Python's serve command: uv with uv.lock or pyproject.toml, else the project's venv, else langgraph on the PATH", () => {
	const uv = repoWith("py-uv", { "langgraph.json": pyGraph, "uv.lock": "" });
	expect(serveCommandOf({ versions: {} }, uv)).toBe(
		'uv run --with "langgraph-cli[inmem]" langgraph dev --no-browser --no-reload --host 127.0.0.1 --port {port}',
	);
	const venvCli =
		process.platform === "win32"
			? ".venv/Scripts/langgraph.exe"
			: ".venv/bin/langgraph";
	const venv = repoWith("py-venv", {
		"langgraph.json": pyGraph,
		[venvCli]: "",
	});
	expect(serveCommandOf({ versions: {} }, venv)).toEndWith(
		"dev --no-browser --no-reload --host 127.0.0.1 --port {port}",
	);
	expect(serveCommandOf({ versions: {} }, venv)).toStartWith(".venv");
	const pip = repoWith("py-pip", { "langgraph.json": pyGraph });
	expect(serveCommandOf({ versions: {} }, pip)).toBe(
		"langgraph dev --no-browser --no-reload --host 127.0.0.1 --port {port}",
	);
	expect(() =>
		serveCommandOf({ versions: {} }, repoWith("no-langgraph", {})),
	).toThrow("no langgraph.json");
});

test("the project's place: the nearest gbench.json up from a subfolder, else langgraph.json's folder", () => {
	const repo = repoWith("place", {
		"gbench.json": "{}",
		"apps/graph/langgraph.json": pyGraph,
	});
	expect(projectPlaceOf(join(repo, "apps", "graph")).folder).toBe(repo);
	const bare = repoWith("place-bare", { "apps/graph/langgraph.json": pyGraph });
	const inside = join(bare, "apps", "graph", "src");
	mkdirSync(inside, { recursive: true });
	expect(projectPlaceOf(inside).folder).toBe(join(bare, "apps", "graph"));
});

test("gbench.json at the root, langgraph.json in the only package that has one: served there, its env file copied; two are refused", () => {
	const files = {
		"gbench.json": "{}",
		"packages/graph/langgraph.json": JSON.stringify({
			...JSON.parse(jsGraph),
			env: ".env",
		}),
		"packages/graph/.env": "KEY=never-read",
	};
	const repo = repoWith("package", files);
	const place = projectPlaceOf(repo);
	expect(place.folder).toBe(repo);
	expect(serveCommandOf(place.config, place.folder)).toMatch(
		/^cd "packages[\\/]graph" && npx @langchain\/langgraph-cli dev .*\{port\}$/,
	);
	expect(copyPathsOf(place.config, place.folder)).toEqual([
		"packages/graph/.env",
	]);
	const two = repoWith("packages", {
		...files,
		"packages/other/langgraph.json": jsGraph,
	});
	expect(() => serveCommandOf({ versions: {} }, two)).toThrow(
		"nor only one below it",
	);
	expect(copyPathsOf({ versions: {} }, two)).toEqual([]);
});

test("T85: the bench's own files of a project go beside its gbench.json, else beside its langgraph.json, never the root by default", () => {
	const beside = repoWith("files-beside", {
		"packages/graph/langgraph.json": jsGraph,
		"packages/graph/gbench.json": "{}",
	});
	expect(benchFilesFolderOf(beside)).toBe(join(beside, "packages", "graph"));
	const bare = repoWith("files-bare", {
		"packages/graph/langgraph.json": jsGraph,
	});
	expect(benchFilesFolderOf(bare)).toBe(join(bare, "packages", "graph"));
	const atRoot = repoWith("files-root", {
		"gbench.json": "{}",
		"packages/graph/langgraph.json": jsGraph,
	});
	expect(benchFilesFolderOf(atRoot)).toBe(atRoot);
});

test("T113: an empty store.seed prefix is refused: it would take the whole store", () => {
	const repo = repoWith("empty-seed", {
		"langgraph.json": jsGraph,
		"gbench.json": JSON.stringify({ store: { seed: [["documents"], []] } }),
	});
	expect(() => projectPlaceOf(repo)).toThrow(
		"store.seed: an empty prefix would take the whole store; name a namespace",
	);
});
