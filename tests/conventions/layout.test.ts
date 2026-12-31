// The layout's convention test (grounding#D32): holds D13's feature folders and §3's forbidden imports.
import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const repoRoot = resolve(import.meta.dir, "../..");

// grounding#D13, calls#D27: the feature folders are read from AGENTS.md's product map, one column per app.
const productMapApps = ["apps/gbench/src", "apps/page/src"];

function featureFoldersFromProductMap(): Record<string, string[]> {
	const agents = readFileSync(join(repoRoot, "AGENTS.md"), "utf8");
	const linesAfterMap = agents
		.slice(agents.indexOf("**The product map**"))
		.split(/\r?\n/)
		.map((line) => line.trim());
	const tableStart = linesAfterMap.findIndex((line) => line.startsWith("|"));
	const tableEnd = linesAfterMap.findIndex(
		(line, index) => index > tableStart && !line.startsWith("|"),
	);
	// the header row and the separator row are skipped
	const mapRows = linesAfterMap.slice(tableStart + 2, tableEnd);
	const cellsOf = (row: string) => row.split("|").slice(2, -1);
	const folderIn = (cell: string) => cell.match(/`([a-z-]+)\/`/)?.[1];
	return Object.fromEntries(
		productMapApps.map((app, column) => [
			app,
			mapRows.flatMap((row) => {
				const folder = folderIn(cellsOf(row)[column] ?? "");
				return folder ? [folder] : [];
			}),
		]),
	);
}

const featureFoldersByApp = featureFoldersFromProductMap();

const workspaceNameToFolder: Record<string, string> = {
	gbench: "apps/gbench",
	"@graph-bench/page": "apps/page",
	"@graph-bench/contracts": "packages/contracts",
	"@graph-bench/langgraph": "packages/langgraph",
	"@graph-bench/anthropic": "packages/anthropic",
};

const skippedFolders = new Set([
	"node_modules",
	".venv",
	"dist",
	".langgraph_api",
	"__pycache__",
]);
const sourceFilePattern = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
const importSpecifierPattern =
	/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g;

function sourceFilesUnder(folder: string): string[] {
	const absolute = join(repoRoot, folder);
	let entries: string[];
	try {
		entries = readdirSync(absolute);
	} catch {
		return [];
	}
	return entries.flatMap((entry) => {
		if (skippedFolders.has(entry)) return [];
		const path = join(absolute, entry);
		if (statSync(path).isDirectory())
			return sourceFilesUnder(join(folder, entry));
		return sourceFilePattern.test(entry) ? [path] : [];
	});
}

/** The repository-relative folder an import lands in (`apps/page/src/shell`), or undefined for a third-party module. */
function importedRepoPath(
	importingFile: string,
	specifier: string,
): string | undefined {
	if (specifier.startsWith(".")) {
		return relative(repoRoot, resolve(dirname(importingFile), specifier))
			.split(sep)
			.join("/");
	}
	const workspaceName = Object.keys(workspaceNameToFolder).find(
		(name) => specifier === name || specifier.startsWith(`${name}/`),
	);
	return workspaceName ? workspaceNameToFolder[workspaceName] : undefined;
}

type ImportEdge = { from: string; to: string };

function importsUnder(folder: string): ImportEdge[] {
	return sourceFilesUnder(folder).flatMap((file) => {
		const from = relative(repoRoot, file).split(sep).join("/");
		return [
			...readFileSync(file, "utf8").matchAll(importSpecifierPattern),
		].flatMap(([, specifier]) => {
			const to = specifier ? importedRepoPath(file, specifier) : undefined;
			return to ? [{ from, to }] : [];
		});
	});
}

const lands = (edge: ImportEdge, prefix: string) =>
	edge.to === prefix || edge.to.startsWith(`${prefix}/`);
const describeEdges = (edges: ImportEdge[]) =>
	edges.map((edge) => `${edge.from} imports ${edge.to}`);
const workspaceImports = [...importsUnder("apps"), ...importsUnder("packages")];

test("AGENTS.md's product map names each app's folders (D27)", () => {
	for (const app of productMapApps)
		expect(featureFoldersByApp[app]).toContain("lib");
});

test("each app's src/ holds only the product map's folders (D13, D27)", () => {
	const offenders = Object.entries(featureFoldersByApp).flatMap(
		([srcFolder, allowed]) =>
			readdirSync(join(repoRoot, srcFolder))
				.filter((entry) =>
					statSync(join(repoRoot, srcFolder, entry)).isDirectory(),
				)
				.filter((folder) => !allowed.includes(folder))
				.map(
					(folder) =>
						`${srcFolder}/${folder}/ is not in AGENTS.md's product map`,
				),
	);
	expect(offenders).toEqual([]);
});

test("a feature's reading/ has its own index.ts, its second entry (rule 1)", () => {
	const src = join(repoRoot, "apps/gbench/src");
	const offenders = readdirSync(src)
		.map((feature) => join(src, feature, "reading"))
		.filter(
			(reading) =>
				existsSync(reading) && !existsSync(join(reading, "index.ts")),
		);
	expect(offenders).toEqual([]);
});

test("packages/* import no apps/*", () => {
	const offenders = workspaceImports.filter(
		(edge) => edge.from.startsWith("packages/") && lands(edge, "apps"),
	);
	expect(describeEdges(offenders)).toEqual([]);
});

test("apps/page imports no packages/langgraph", () => {
	const offenders = workspaceImports.filter(
		(edge) =>
			edge.from.startsWith("apps/page/") && lands(edge, "packages/langgraph"),
	);
	expect(describeEdges(offenders)).toEqual([]);
});

test("nothing in the workspace imports examples/", () => {
	const offenders = workspaceImports.filter((edge) => lands(edge, "examples"));
	expect(describeEdges(offenders)).toEqual([]);
});

test("the examples import nothing of the repository (PD85)", () => {
	const offenders = readdirSync(join(repoRoot, "examples")).flatMap((example) =>
		importsUnder(`examples/${example}`).filter(
			(edge) => !lands(edge, `examples/${example}`),
		),
	);
	expect(describeEdges(offenders)).toEqual([]);
});

// see-graph §3: the imports that must not exist between the instance's features and the page.
const forbiddenImports: Array<{ from: string; to: string; why: string }> = [
	{
		from: "apps/page/",
		to: "apps/gbench",
		why: "the page reads only the instance's APIs",
	},
	{
		from: "apps/gbench/src/records/",
		to: "apps/gbench/src/discovery",
		why: "records knows no server",
	},
	{
		from: "apps/gbench/src/records/",
		to: "apps/gbench/src/runs",
		why: "records knows no server",
	},
	{
		from: "apps/gbench/src/discovery/",
		to: "apps/gbench/src/runs",
		why: "the instance's watch calls both (D12)",
	},
];

// runs-cases-waves §8: cases/ is an experiment's one way from runs to cases; a recording knows neither.
forbiddenImports.push(
	...["cases", "experiment"].map((feature) => ({
		from: "apps/gbench/src/recording/",
		to: `apps/gbench/src/${feature}`,
		why: "recording counts runs by itself",
	})),
);

// calls §3: calls/ is handed what it folds.
forbiddenImports.push(
	...["runs", "discovery", "instance"].map((feature) => ({
		from: "apps/gbench/src/calls/",
		to: `apps/gbench/src/${feature}`,
		why: "calls is handed what it folds",
	})),
);

// cost-cache §3: cache prices its double writes through cost, never the reverse; calls is handed cost and cache facts;
// neither cost nor cache reaches the CLI's or the instance's own features.
forbiddenImports.push(
	{
		from: "apps/gbench/src/cost/",
		to: "apps/gbench/src/cache",
		why: "cache prices through cost, never the reverse",
	},
	...["cost", "cache"].map((feature) => ({
		from: "apps/gbench/src/calls/",
		to: `apps/gbench/src/${feature}`,
		why: "calls is handed its cost and cache facts",
	})),
	...["cost", "cache"].flatMap((feature) =>
		["runs", "discovery", "instance"].map((caller) => ({
			from: `apps/gbench/src/${feature}/`,
			to: `apps/gbench/src/${caller}`,
			why: `${caller} composes ${feature}, never the reverse`,
		})),
	),
);

// redesign#D8: the page's Cost, Cache and Experiments tools open the Calls tool's entry as Cache and Lab do (its
// call view, opened from a row, cost-cache#D20); the page's lib/ imports no tool.
forbiddenImports.push(
	...[
		"calls",
		"cache",
		"cost",
		"client",
		"state",
		"store",
		"graph",
		"experiment",
		"lab",
		"hub",
		"runs",
		"shell",
	].map((tool) => ({
		from: "apps/page/src/lib/",
		to: `apps/page/src/${tool}`,
		why: "the page's lib/ is under the tools, never over them",
	})),
);

// redesign#D6: lib/tool-page is the one way to make a list page; what it holds (the bar and keys, the pane, the run's
// clock against the rows) is imported by nothing outside it but through its entry.
test("nothing outside lib/tool-page imports what is inside it, only its entry", () => {
	const inside = "apps/page/src/lib/tool-page";
	const entry = [inside, `${inside}/index`];
	const offenders = workspaceImports.filter(
		(edge) =>
			lands(edge, inside) &&
			!edge.from.startsWith(`${inside}/`) &&
			!entry.includes(edge.to),
	);
	expect(describeEdges(offenders)).toEqual([]);
});

// redesign#D7: calls/ is under Graph and State and knows neither; State never imports Graph.
forbiddenImports.push(
	...["graph", "state"].map((tool) => ({
		from: "apps/page/src/calls/",
		to: `apps/page/src/${tool}`,
		why: "calls is under Graph and State, never over them",
	})),
	{
		from: "apps/page/src/state/",
		to: "apps/page/src/graph",
		why: "State never imports Graph; Graph imports State's entry",
	},
);

// cost-cache §3: the page's Cost and Cache tools read only the contracts, the page's lib/ and theme/, and, for
// cache/, the Calls tool's entry (its call view, opened from a Cache row, D20); and since the Runs page, runs/'s entry:
// every view draws the runs of the time through its one list.
const pageToolImportsAllowed: Record<string, string[]> = {
	"apps/page/src/cost": [
		"packages/contracts",
		"apps/page/src/lib",
		"apps/page/src/theme",
	],
	"apps/page/src/cache": [
		"packages/contracts",
		"apps/page/src/lib",
		"apps/page/src/theme",
	],
	// node-replay#D8: the page's experiment/ is the Experiments screen's slot, empty until it is rebuilt.
	"apps/page/src/experiment": [
		"packages/contracts",
		"apps/page/src/lib",
		"apps/page/src/theme",
	],
	// call-labs §3: the page's lab/ also opens the Calls tool's entry (its context component and call view).
	"apps/page/src/lab": [
		"packages/contracts",
		"apps/page/src/lib",
		"apps/page/src/theme",
	],
};
const opensCallsEntry = (tool: string) =>
	["cache", "cost", "experiment", "lab"].some((name) => tool.endsWith(name));
const pageCallsEntry = ["apps/page/src/calls", "apps/page/src/calls/index"];
const opensRunsEntry = (tool: string) =>
	["cache", "cost"].some((name) => tool.endsWith(name));
const pageRunsEntry = ["apps/page/src/runs", "apps/page/src/runs/index"];
const pageLabEntry = ["apps/page/src/lab", "apps/page/src/lab/index"];
const opensLabEntry = (tool: string) => tool.endsWith("experiment");
// store-capture §5: the pair page shows the store each side left, through the page store/'s entry.
const pageStoreEntry = ["apps/page/src/store", "apps/page/src/store/index"];
const opensStoreEntry = (tool: string) => tool.endsWith("experiment");

for (const [tool, allowed] of Object.entries(pageToolImportsAllowed)) {
	test(`${tool}/ imports only ${allowed.join(", ")}${opensCallsEntry(tool) ? " and the page calls/' entry" : ""}${opensRunsEntry(tool) ? " and the page runs/' entry" : ""}${opensLabEntry(tool) ? " and the page lab/' entry" : ""}${opensStoreEntry(tool) ? " and the page store/' entry" : ""} (cost-cache §3, call-labs §3, experiments §3)`, () => {
		const offenders = workspaceImports.filter(
			(edge) =>
				edge.from.startsWith(`${tool}/`) &&
				!lands(edge, tool) &&
				!allowed.some((prefix) => lands(edge, prefix)) &&
				!(opensCallsEntry(tool) && pageCallsEntry.includes(edge.to)) &&
				!(opensRunsEntry(tool) && pageRunsEntry.includes(edge.to)) &&
				!(opensLabEntry(tool) && pageLabEntry.includes(edge.to)) &&
				!(opensStoreEntry(tool) && pageStoreEntry.includes(edge.to)),
		);
		expect(describeEdges(offenders)).toEqual([]);
	});
}

test("packages/langgraph/chat-events imports nothing of the workspace but itself (calls §3)", () => {
	const chatEvents = "packages/langgraph/chat-events";
	const offenders = workspaceImports.filter(
		(edge) =>
			edge.from.startsWith(`${chatEvents}/`) && !lands(edge, chatEvents),
	);
	expect(describeEdges(offenders)).toEqual([]);
});

// call-labs §3: the call lab is composed by runs/ (show's lab: and v: forms) and instance/ (CallDetail.labs); the
// features it reads never reach back into it, and it reaches no caller of its own.
forbiddenImports.push(
	...["calls", "cost", "cache"].map((feature) => ({
		from: `apps/gbench/src/${feature}/`,
		to: "apps/gbench/src/lab",
		why: "lab reads it, never the reverse",
	})),
	...["runs", "discovery", "instance"].map((caller) => ({
		from: "apps/gbench/src/lab/",
		to: `apps/gbench/src/${caller}`,
		why: `${caller} composes lab, never the reverse`,
	})),
);

// node-replay#D8: the lab is a scratch pad: it never imports the experiment, its judging or its replay.
forbiddenImports.push(
	...["experiment", "compare", "replay"].map((feature) => ({
		from: "apps/gbench/src/lab/",
		to: `apps/gbench/src/${feature}`,
		why: "a lab never feeds an experiment",
	})),
);

test("packages/anthropic imports nothing of the workspace (call-labs §3: Anthropic's words only)", () => {
	const anthropic = "packages/anthropic";
	const offenders = workspaceImports.filter(
		(edge) => edge.from.startsWith(`${anthropic}/`) && !lands(edge, anthropic),
	);
	expect(describeEdges(offenders)).toEqual([]);
});

for (const rule of forbiddenImports) {
	test(`${rule.from} imports no ${rule.to}: ${rule.why}`, () => {
		const offenders = workspaceImports.filter(
			(edge) => edge.from.startsWith(rule.from) && lands(edge, rule.to),
		);
		expect(describeEdges(offenders)).toEqual([]);
	});
}
