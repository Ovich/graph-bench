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

test("T127 round 2: a running repository's dot names what runs, the main checkout as main, never an empty 'running: '", () => {
	const html = renderToStaticMarkup(
		<RepositoryList
			rows={repositoriesOf([
				entry({ key: "m", folder: "C:\\JOBAPP", state: "running" }),
			])}
			experiments={{}}
			actionsOf={() => null}
		/>,
	);
	expect(html).toContain('title="running: main"');
	expect(html).not.toMatch(/title="running: ?"/);
});

test("T127 round 2: a project's link says it opens the project's own bench, on its own port, not the index's", () => {
	const html = renderToStaticMarkup(
		<RepositoryList
			rows={repositoriesOf([entry({ key: "m", folder: "C:\\JOBAPP" })])}
			experiments={{}}
			actionsOf={() => null}
		/>,
	);
	expect(html).toMatch(/<a href="\/open\/m" title="[^"]*its own port[^"]*">/);
});

test("T127 round 2 (V2-33): a project's name, place and state wrap inside their column, never over the next one", async () => {
	const sheet = await Bun.file(
		new URL("./index-page.css", import.meta.url),
	).text();
	const rule = (selector: string) =>
		new RegExp(
			`\\n${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`,
		).exec(sheet)?.[1] ?? "";
	expect(rule(".hubname")).toContain("flex-wrap: wrap");
	expect(rule(".hubname")).toContain("min-width: 0");
	// V4-11: a path breaks at its separators, inside a part only when that part alone is wider than the column
	expect(rule(".hubwithin")).toContain("overflow-wrap: break-word");
	expect(rule(".hubwithin")).not.toContain("anywhere");
});

test("V4-11: a repository's path may break after each separator only; a project with no run, no cap, no experiment says so", () => {
	const html = renderToStaticMarkup(
		<RepositoryList
			rows={repositoriesOf([
				entry({
					key: "t",
					folder: "C:\\Users\\stefa\\AppData\\Local\\Temp\\app",
					repository: "C:\\Users\\stefa\\AppData\\Local\\Temp\\app",
				}),
			])}
			experiments={{}}
			actionsOf={() => null}
		/>,
	);
	expect(html).toContain(
		"C:\\<wbr/>Users\\<wbr/>stefa\\<wbr/>AppData\\<wbr/>Local\\<wbr/>Temp\\<wbr/>app",
	);
	const text = html.replace(/<[^>]*>/g, " ").replaceAll(/\s+/g, " ");
	expect(text).toContain("no cap no run none");
});
