// The layout's convention test (grounding#D32): holds D13's feature folders and §3's forbidden imports.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const repoRoot = resolve(import.meta.dir, "../..");

// grounding#D13: product features (this sprint's and the ones the plan names for later) or `lib/`.
const featureFoldersByApp: Record<string, string[]> = {
	"apps/gbench/src": [
		"lib",
		"instance",
		"records",
		"doctor",
		"discovery",
		"attach",
		"runs",
		"calls",
		"cost",
		"cache",
		"labs",
		"experiments",
	],
	"apps/page/src": [
		"lib",
		"shell",
		"theme",
		"graph",
		"runs",
		"attention",
		"calls",
		"cost",
		"cache",
		"experiments",
	],
};

const workspaceNameToFolder: Record<string, string> = {
	gbench: "apps/gbench",
	"@graph-bench/page": "apps/page",
	"@graph-bench/contracts": "packages/contracts",
	"@graph-bench/langgraph": "packages/langgraph",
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

test("each app's src/ holds only product features or lib/ (D13)", () => {
	const offenders = Object.entries(featureFoldersByApp).flatMap(
		([srcFolder, allowed]) =>
			readdirSync(join(repoRoot, srcFolder))
				.filter((entry) =>
					statSync(join(repoRoot, srcFolder, entry)).isDirectory(),
				)
				.filter((folder) => !allowed.includes(folder))
				.map(
					(folder) =>
						`${srcFolder}/${folder}/ is neither a product feature of D13 nor lib/`,
				),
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

test("nothing in the workspace imports examples/ or probes/", () => {
	const offenders = workspaceImports.filter(
		(edge) => lands(edge, "examples") || lands(edge, "probes"),
	);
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

for (const rule of forbiddenImports) {
	test(`${rule.from} imports no ${rule.to}: ${rule.why}`, () => {
		const offenders = workspaceImports.filter(
			(edge) => edge.from.startsWith(rule.from) && lands(edge, rule.to),
		);
		expect(describeEdges(offenders)).toEqual([]);
	});
}
