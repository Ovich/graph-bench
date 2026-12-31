// What puts a version's packages in the bench's copy: its lockfile's own tool, in the lockfile's folder; gbench.json's
// install before it; read the same from a commit as from its files. No package is installed here.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gitFed } from "../lib/git";
import { git } from "../lib/git-fixture";
import { packagesInCommit, packagesOnDisk } from "./packages";
import { projectPlaceOf } from "./reading/project-config";

const root = mkdtempSync(join(tmpdir(), "gbench-packages-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const JS = JSON.stringify({ node_version: "20", graphs: { desk: "./g.ts:g" } });
const PY = JSON.stringify({ graphs: { desk: "./g.py:g" } });
const PACKAGES = JSON.stringify({ dependencies: { zod: "4" } });

/** These files as one commit on `main`, by one git process: each git process costs, and a test's are killed at its timeout. */
function commitOf(repoRoot: string, files: Record<string, string>): string {
	git(repoRoot, "init", "-q", "-b", "main");
	const stream = [
		"commit refs/heads/main",
		"committer test <test@example.com> 0 +0000",
		"data 3",
		"one",
		...Object.entries(files).flatMap(([path, text]) => [
			`M 100644 inline ${path}`,
			`data ${Buffer.byteLength(text)}`,
			text,
		]),
		"",
	].join("\n");
	const imported = gitFed(repoRoot, stream, "fast-import", "--quiet");
	if (!imported.isDone) throw new Error(`git fast-import: ${imported.refusal}`);
	return "main";
}

let made = 0;
/** What a repository of these files needs, its project at `inRepo`: from its commit, and the same from its files. */
function needed(files: Record<string, string>, inRepo = "") {
	const repoRoot = join(root, `repo-${++made}`);
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(repoRoot, path)), { recursive: true });
		writeFileSync(join(repoRoot, path), text);
	}
	const commit = commitOf(repoRoot, files);
	const { config } = projectPlaceOf(join(repoRoot, inRepo));
	const inCommit = packagesInCommit(config, { repoRoot, commit, inRepo });
	expect(packagesOnDisk(config, repoRoot, inRepo)).toEqual(inCommit);
	return inCommit;
}

// one repository a test: each lockfile its own
const BY_LOCKFILE: [
	lockfile: string,
	text: string,
	graphs: string,
	wanted: object,
][] = [
	[
		"package-lock.json",
		"{}",
		JS,
		{
			command: "npm ci",
			folder: "",
			from: "package-lock.json",
			leaves: ["node_modules"],
		},
	],
	["pnpm-lock.yaml", "", JS, { command: "pnpm install --frozen-lockfile" }],
	["bun.lock", "", JS, { command: "bun install --frozen-lockfile" }],
	[
		"yarn.lock",
		"# yarn lockfile v1\n",
		JS,
		{ command: "yarn install --frozen-lockfile" },
	],
	[
		"yarn.lock",
		"__metadata:\n  version: 8\n",
		JS,
		{ command: "yarn install --immutable" },
	],
	["uv.lock", "", PY, { command: "uv sync --frozen", leaves: [".venv"] }],
];
for (const [lockfile, text, graphs, wanted] of BY_LOCKFILE)
	test(`each lockfile by its own tool: ${lockfile}${text ? ` (${text.split("\n")[0]})` : ""}`, () => {
		expect(
			needed({
				"langgraph.json": graphs,
				"package.json": PACKAGES,
				[lockfile]: text,
			}).install,
		).toMatchObject(wanted);
	});

test("each lockfile by its own tool: poetry.lock and requirements.txt", () => {
	const commandOf = (lockfile: string, text: string) =>
		needed({ "langgraph.json": PY, "package.json": PACKAGES, [lockfile]: text })
			.install?.command;
	expect(commandOf("poetry.lock", "")).toEndWith("&& poetry install");
	expect(commandOf("requirements.txt", "zod\n")).toContain(
		"pip install -r requirements.txt",
	);
});

test("the nearest lockfile up to the repository's root, of the graphs' own language, by the tool package.json names", () => {
	const desk = "apps/desk";
	expect(
		needed(
			{
				"package-lock.json": "{}",
				[`${desk}/langgraph.json`]: JS,
				[`${desk}/package.json`]: PACKAGES,
			},
			desk,
		).install,
	).toMatchObject({
		command: "npm ci",
		folder: "",
		leaves: ["node_modules"],
	});
	expect(
		needed(
			{
				"package-lock.json": "{}",
				[`${desk}/langgraph.json`]: PY,
				[`${desk}/uv.lock`]: "",
			},
			desk,
		).install,
	).toMatchObject({ folder: desk, leaves: [`${desk}/.venv`] });
	// gbench.json at the root, the graphs served from a folder below it
	expect(
		needed({
			"gbench.json": "{}",
			[`${desk}/langgraph.json`]: JS,
			[`${desk}/package.json`]: PACKAGES,
			[`${desk}/yarn.lock`]: "",
		}).install,
	).toMatchObject({ folder: desk });
	expect(
		needed({
			"langgraph.json": JS,
			"package.json": JSON.stringify({ packageManager: "yarn@1.22.22" }),
			"package-lock.json": "{}",
			"yarn.lock": "",
		}).install?.command,
	).toStartWith("yarn install");
});

test("gbench.json's install before any lockfile; nothing installed where its copied files bring the packages", () => {
	const files = {
		"langgraph.json": JS,
		"package.json": PACKAGES,
		"package-lock.json": "{}",
	};
	const withVersions = (versions: object) =>
		needed({ ...files, "gbench.json": JSON.stringify({ versions }) });
	expect(withVersions({ install: "make install" }).install).toEqual({
		command: "make install",
		folder: "",
		from: "gbench.json",
		leaves: ["node_modules"],
	});
	expect(withVersions({ copy: [".env", "node_modules"] })).toEqual({});
	expect(withVersions({ copy: [".env"] }).install?.command).toBe("npm ci");
});

test('V1-54: versions.install "none", or false, installs nothing, whatever the lockfile says', () => {
	const files = {
		"langgraph.json": JS,
		"package.json": PACKAGES,
		"package-lock.json": "{}",
	};
	for (const install of ["none", false])
		expect(
			needed({
				...files,
				"gbench.json": JSON.stringify({ versions: { install } }),
			}),
		).toEqual({});
	// anything else not a command is refused, naming "none"
	expect(() =>
		needed({
			...files,
			"gbench.json": JSON.stringify({ versions: { install: 1 } }),
		}),
	).toThrow('versions.install is a command, or "none" to install nothing');
});

test("packages and no lockfile: said, with what to write; none needed, or a Python project uv resolves: nothing", () => {
	expect(needed({ "langgraph.json": JS, "package.json": PACKAGES })).toEqual({
		lacking: expect.stringContaining(
			'say how in gbench.json at the project\'s root: { "versions": { "install": "npm install" } }',
		),
	});
	expect(
		needed({ "langgraph.json": JS, "package.json": '{ "type": "module" }' }),
	).toEqual({});
	expect(needed({ "langgraph.json": PY, "pyproject.toml": "" })).toEqual({});
	expect(
		needed({
			"langgraph.json": JS,
			"package.json": PACKAGES,
			"gbench.json": JSON.stringify({
				versions: { serve: "make serve PORT={port}" },
			}),
		}),
	).toEqual({});
});
