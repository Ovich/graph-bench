import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Project } from ".";

const scratchFolders: string[] = [];
afterEach(() => {
	for (const folder of scratchFolders.splice(0))
		rmSync(folder, { recursive: true, force: true });
});

/** A scratch git repository holding `files`, by path relative to its root. */
function scratchRepo(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "gbench-project-"));
	scratchFolders.push(root);
	mkdirSync(join(root, ".git"));
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(join(root, path, ".."), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	return root;
}

const pyConfig = JSON.stringify({
	dependencies: ["."],
	graphs: { agent: "./src/graph.py:graph" },
});

test("find walks up to the config, and stops at the git root", () => {
	const root = scratchRepo({
		"app/langgraph.json": pyConfig,
		"app/src/graph.py": "graph = 1",
		"other/deep/x.txt": "",
	});
	const found = Project.find(join(root, "app", "src"));
	expect(found?.configFile).toBe(join(root, "app", "langgraph.json"));
	expect(found?.language).toBe("python");
	expect(found?.graphs[0]).toMatchObject({ id: "agent", exportName: "graph" });
	expect(Project.find(join(root, "other", "deep"))).toBeNull();
});

test("the start command per toolchain, with a cd when the config lives above", () => {
	const js = scratchRepo({
		"langgraph.json": JSON.stringify({
			node_version: "20",
			graphs: { a: "./g.ts:graph" },
		}),
	});
	const jsConfig = Project.find(js);
	if (!jsConfig) throw new Error("no config");
	expect(Project.startCommand(jsConfig, js)).toBe(
		"npx @langchain/langgraph-cli dev --no-browser --no-reload --host localhost --port 2024",
	);
	mkdirSync(join(js, "sub"));
	expect(Project.startCommand(jsConfig, join(js, "sub"))).toStartWith("cd ");

	const uv = scratchRepo({ "langgraph.json": pyConfig, "uv.lock": "" });
	const uvConfig = Project.find(uv);
	if (!uvConfig) throw new Error("no config");
	expect(Project.startCommand(uvConfig, uv)).toStartWith(
		'uv run --with "langgraph-cli[inmem]" langgraph dev',
	);

	const pip = scratchRepo({ "langgraph.json": pyConfig });
	const pipConfig = Project.find(pip);
	if (!pipConfig) throw new Error("no config");
	expect(Project.startCommand(pipConfig, pip)).toBe(
		"langgraph dev --no-browser --no-reload --host 127.0.0.1 --port 2024",
	);
	expect(Project.installLine(pipConfig)).toContain("pip install");
});

test("problems: each one names what to change; a clean config has none", () => {
	const clean = scratchRepo({
		"langgraph.json": pyConfig,
		"src/graph.py": "graph = 1",
	});
	const cleanConfig = Project.find(clean);
	if (!cleanConfig) throw new Error("no config");
	expect(Project.problems(cleanConfig)).toEqual([]);

	const broken = scratchRepo({
		"langgraph.json": JSON.stringify({
			graphs: {
				"bad id": "./src/missing.py:graph",
				noexport: "./src/graph.py:other",
			},
		}),
		"src/graph.py": "graph = 1",
	});
	const brokenConfig = Project.find(broken);
	if (!brokenConfig) throw new Error("no config");
	const found = Project.problems(brokenConfig).join("\n");
	expect(found).toContain('"bad id" holds a character');
	expect(found).toContain("./src/missing.py not found");
	expect(found).toContain("never names other");
	expect(found).toContain('no "dependencies"');

	const unparsable = scratchRepo({ "langgraph.json": "{ nope" });
	const unparsableConfig = Project.find(unparsable);
	if (!unparsableConfig) throw new Error("no config");
	expect(Project.problems(unparsableConfig)[0]).toContain(
		"does not parse as JSON",
	);
});

test("c1v1-5: a Python graph named by its module is found as LangGraph Python imports it, a module or a package; one nowhere is said a module", () => {
	const repo = scratchRepo({
		"langgraph.json": JSON.stringify({
			dependencies: ["."],
			graphs: {
				dev_agent_py: "src.dev.agent:graph",
				packaged_py: "src.dev:graph",
				lost_py: "src.dev.lost:graph",
			},
		}),
		"src/dev/agent.py": "graph = 1",
		"src/dev/__init__.py": "graph = 2",
	});
	const config = Project.find(repo);
	if (!config) throw new Error("no config");
	expect(Project.problems(config)).toEqual([
		`lost_py: module src.dev.lost not found under ${repo} nor its "dependencies": fix its module path in langgraph.json`,
	]);
});

test("T15, one project a repository: its root, a subfolder and its server's folder open the same one; outside any, none", () => {
	const repo = scratchRepo({
		"gbench.json": "{}",
		"apps/graph/langgraph.json": "{}",
	});
	const sub = join(repo, "apps", "graph");
	const never = () => false;
	expect(Project.opened(repo, never)).toEqual({
		folder: repo,
		why: "its repository",
	});
	expect(Project.opened(sub, never).folder).toBe(repo);
	const bare = scratchRepo({ "apps/graph/langgraph.json": "{}" });
	for (const from of [bare, join(bare, "apps", "graph"), join(bare, "apps")])
		expect(Project.opened(from, never)).toEqual({
			folder: bare,
			why: "its repository",
		});
	// two servers in one repository: each its own project, from its own folder
	const two = scratchRepo({
		"apps/a/langgraph.json": "{}",
		"apps/b/langgraph.json": "{}",
	});
	expect(Project.opened(join(two, "apps", "b"), never)).toEqual({
		folder: join(two, "apps", "b"),
		why: "its server, one of the repository's",
	});
	// T68: a gbench.json at the root of a repository of two servers splits nothing into one
	writeFileSync(join(two, "gbench.json"), "{}");
	expect(Project.opened(join(two, "apps", "a"), never).folder).toBe(
		join(two, "apps", "a"),
	);
	const loose = mkdtempSync(join(tmpdir(), "gbench-loose-"));
	scratchFolders.push(loose);
	expect(Project.opened(loose, never)).toEqual({
		folder: loose,
		why: "this folder",
	});
	expect(Project.opened(tmpdir(), never)).toEqual({
		folder: resolve(tmpdir()),
		why: "no project here",
		isOutside: true,
	});
	expect(Project.opened(tmpdir(), () => true).isOutside).toBe(undefined);
	writeFileSync(join(loose, "langgraph.json"), "{}");
	mkdirSync(join(loose, "src"));
	expect(Project.opened(join(loose, "src"), never)).toEqual({
		folder: loose,
		why: "nearest langgraph.json",
	});
});

test("T68, the client's shape: a gbench.json added beside the one server, then above it, never moves the project off the repository's root", () => {
	const repo = scratchRepo({
		"packages/graph-server/langgraph.json": JSON.stringify({
			graphs: { soft_skills: "./src/graph.ts:graph" },
		}),
	});
	const server = join(repo, "packages", "graph-server");
	const never = () => false;
	const before = [repo, server].map((from) => Project.opened(from, never));
	writeFileSync(join(server, "gbench.json"), '{ "dataVersion": "1" }');
	for (const from of [repo, server])
		expect(Project.opened(from, never)).toEqual({
			folder: repo,
			why: "its repository",
		});
	expect(before.map(({ folder }) => folder)).toEqual([repo, repo]);
	writeFileSync(join(repo, "packages", "gbench.json"), "{}");
	expect(Project.opened(server, never).folder).toBe(repo);
});

test("C3 #4: a JS project whose packages are not installed says the install its lockfile implies; installed, nothing", () => {
	const jsConfig = JSON.stringify({
		graphs: { agent: "./src/graph.ts:graph" },
	});
	for (const [lockfile, install] of [
		[undefined, "npm install"],
		["package-lock.json", "npm install"],
		["yarn.lock", "yarn install"],
		["pnpm-lock.yaml", "pnpm install"],
	] as const) {
		const root = scratchRepo({
			"app/langgraph.json": jsConfig,
			"app/package.json": "{}",
			...(lockfile ? { [lockfile]: "" } : {}),
		});
		const config = Project.find(join(root, "app"));
		if (!config) throw new Error("no config");
		expect([lockfile, Project.installLine(config)]).toEqual([
			lockfile,
			install,
		]);
		// a workspace's packages installed at the repository's root count
		mkdirSync(join(root, "node_modules"));
		expect([lockfile, Project.installLine(config)]).toEqual([
			lockfile,
			undefined,
		]);
	}
});
