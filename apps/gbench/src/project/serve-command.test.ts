// T12: the serve advice honours the project: gbench.json's `versions.serve`, else its package's own script that runs
// LangGraph's dev, else its installed CLI, never npx then; always on the port asked, always with --no-reload.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectServeCommand } from "./serve-command";

function jsProject(files: Record<string, string>) {
	const root = mkdtempSync(join(tmpdir(), "gbench-serve-"));
	mkdirSync(join(root, ".git"));
	const served = join(root, "graph-server");
	mkdirSync(served);
	writeFileSync(
		join(served, "langgraph.json"),
		JSON.stringify({
			node_version: "22",
			graphs: { intake: "./graph.ts:graph" },
		}),
	);
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(join(root, path, ".."), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	return { root, served };
}

test("gbench.json's versions.serve first, on the port asked, without the watcher", () => {
	const { root, served } = jsProject({
		"gbench.json": JSON.stringify({
			versions: {
				serve:
					"pnpm --filter @app/graph-server exec langgraphjs dev --port {port}",
			},
		}),
		"graph-server/package.json": JSON.stringify({
			scripts: { serve: "langgraphjs dev --port 2024" },
		}),
	});
	expect(projectServeCommand(served, "js", 2024)).toEqual({
		folder: root,
		command:
			"pnpm --filter @app/graph-server exec langgraphjs dev --no-reload --port 2024",
	});
});

test("else the package's own serve script, with the package manager its lockfile names, on the attached port", () => {
	const { served } = jsProject({
		"pnpm-lock.yaml": "",
		"graph-server/package.json": JSON.stringify({
			scripts: {
				build: "tsc",
				serve: "langgraphjs dev --no-browser --port 2024",
			},
		}),
	});
	// T87: the port said even where the script hard-codes it
	expect(projectServeCommand(served, "js", 2024).command).toBe(
		"pnpm run serve --no-reload --port 2024",
	);
	expect(projectServeCommand(served, "js", 2030).command).toBe(
		"pnpm run serve --no-reload --port 2030",
	);
});

test("else its installed CLI, never npx; npx only when nothing is installed", () => {
	const { served } = jsProject({
		"node_modules/@langchain/langgraph-cli/package.json": "{}",
	});
	const installed = projectServeCommand(served, "js", 2024).command;
	expect(installed).toStartWith("npm exec -- langgraphjs dev");
	expect(installed).toContain("--no-reload");
	expect(installed).toContain("--port 2024");
	const bare = jsProject({}).served;
	expect(projectServeCommand(bare, "js", 2024).command).toStartWith(
		"npx @langchain/langgraph-cli dev",
	);
});
