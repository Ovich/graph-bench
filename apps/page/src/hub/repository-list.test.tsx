// T26: the index names each repository once, under its own columns, its checkouts and folders as lines under it; a
// repository runs when any of its benches does.
import { expect, test } from "bun:test";
import type { ProjectEntry, ProjectsExperiments } from "@graph-bench/contracts";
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
	expect(text).toContain("no budget no run none");
});

test("F8: a budget and experiments that couldn't be read are said so, on the repository's row and each checkout's, never as no cap or none", () => {
	const textOf = (experiments: ProjectsExperiments) =>
		renderToStaticMarkup(
			<RepositoryList
				rows={repositoriesOf([
					entry({ key: "a", folder: "C:\\JOBAPP" }),
					entry({ key: "b", folder: "C:\\JOBAPP\\apps\\api" }),
				])}
				experiments={experiments}
				actionsOf={() => null}
			/>,
		)
			.replace(/<[^>]*>/g, " ")
			.replaceAll("&#x27;", "'")
			.replaceAll(/\s+/g, " ");
	const why = "it broke";
	const neither = textOf({
		a: { experiments: [], unreadable: { budget: why, experiments: why } },
		b: { experiments: [], unreadable: { budget: why, experiments: why } },
	});
	expect(neither).toContain("couldn't be read no run couldn't be read");
	expect(neither).not.toMatch(/no cap|none/);
	expect(neither.match(/couldn't be read/g)).toHaveLength(6);
	const oneHalf = textOf({
		a: {
			experiments: [{ phase: "running" } as never],
			unreadable: { budget: why },
		},
		b: { experiments: [], unreadable: { experiments: why } },
	});
	expect(oneHalf).toContain("couldn't be read");
	expect(oneHalf).toContain("1 · others couldn't be read");
	expect(oneHalf).not.toContain("no cap");
});

test("F15: a repository's spend is said in cents, one under a cent as that: it never reads as zero", () => {
	const budgetShown = (spent: number) =>
		renderToStaticMarkup(
			<RepositoryList
				rows={repositoriesOf([entry({ key: "a", folder: "C:\\JOBAPP" })])}
				experiments={{ a: { experiments: [], budget: { spent, dollars: 5 } } }}
				actionsOf={() => null}
			/>,
		).match(/<\/i>([^<]+)<\/span>/)?.[1];
	expect(budgetShown(0)).toBe("$0.00 of $5.00");
	expect(budgetShown(0.0032)).toBe("&lt; $0.01 of $5.00");
	expect(budgetShown(0.01)).toBe("$0.01 of $5.00");
	expect(budgetShown(1.234)).toBe("$1.23 of $5.00");
});

test("F12: an experiment not ended counts as running only where its own bench is up", () => {
	const experimentsShown = (...states: ProjectEntry["state"][]) => {
		const html = renderToStaticMarkup(
			<RepositoryList
				rows={repositoriesOf(
					states.map((state, k) =>
						entry({ key: `${k}`, folder: `C:\\JOBAPP\\f${k}`, state }),
					),
				)}
				experiments={Object.fromEntries(
					states.map((_, k) => [
						`${k}`,
						{
							experiments: [
								{ phase: "running" } as never,
								{ phase: "ended" } as never,
							],
						},
					]),
				)}
				actionsOf={() => null}
			/>,
		);
		return [...html.matchAll(/<span>(\d+(?: · \d+ running)?)<\/span>/g)].map(
			([, words]) => words,
		);
	};
	expect(experimentsShown("stopped")).toEqual(["2"]);
	expect(experimentsShown("running")).toEqual(["2 · 1 running"]);
	// the repository's row, then each folder's line
	expect(experimentsShown("stopped", "running")).toEqual([
		"4 · 1 running",
		"2",
		"2 · 1 running",
	]);
});
