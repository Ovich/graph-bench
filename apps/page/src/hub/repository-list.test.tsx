// T26: the index names each repository once, under its own columns, its checkouts and folders as lines under it; a
// repository runs when any of its benches does.
import { expect, test } from "bun:test";
import type { ProjectEntry } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { RepositoryList, repositoriesOf } from "./repository-list";

const entry = (
	fields: Partial<ProjectEntry> & Pick<ProjectEntry, "key">,
): ProjectEntry => ({
	name: "JOBAPP",
	folder: null,
	repository: "C:\\JOBAPP",
	folderGone: false,
	newer: false,
	state: "stopped",
	graphRunning: false,
	port: null,
	url: null,
	lastRun: null,
	runs: 0,
	bytes: 1024,
	kind: "server",
	...fields,
});

const projects = [
	entry({ key: "a", folder: "C:\\JOBAPP" }),
	entry({
		key: "b",
		folder: "C:\\JOBAPP\\.claude\\worktrees\\draft-fixtures",
		state: "running",
		lastRun: {
			graph: "intake",
			run: "r1",
			startedAt: "2026-12-22T00:40:00Z",
			status: "success",
		},
	}),
	entry({ key: "c", folder: "C:\\JOBAPP\\apps\\api" }),
	entry({
		key: "d",
		name: "stefa",
		folder: "C:\\Users\\stefa",
		repository: "C:\\Users\\stefa",
	}),
];

test("one row per repository, at work first; its own header, never the experiments' columns", () => {
	const rows = repositoriesOf(projects);
	expect(rows.map(({ name, entries }) => [name, entries.length])).toEqual([
		["JOBAPP", 3],
		["stefa", 1],
	]);
	const html = renderToStaticMarkup(
		<RepositoryList
			rows={rows}
			experiments={{
				b: {
					experiments: [
						{ phase: "running" } as never,
						{ phase: "ended" } as never,
					],
				},
			}}
			actionsOf={() => null}
		/>,
	);
	const text = html.replace(/<[^>]*>/g, " ").replaceAll(/\s+/g, " ");
	expect(text).toContain("Project Budget Last run Experiments On disk");
	expect(text).not.toContain("Best");
	expect(text).toContain("main stopped");
	expect(text).toContain(".claude\\worktrees\\draft-fixtures running");
	expect(text).toContain("apps\\api stopped");
	expect(text).toContain("2 · 1 running");
	expect(html.match(/data-testid="repository-row"/g)).toHaveLength(2);
	expect(html).toContain('title="running: .claude\\worktrees\\draft-fixtures"');
});
