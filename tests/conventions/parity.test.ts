// The parity table (one-design#D6, #D16): docs/parity.md says, per component of the page, the CLI command that gives
// its data; the page's `data-component` names are all in it and each command exists in its verb's --help.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import {
	parseCommand,
	verbHelpText,
} from "../../apps/gbench/src/lib/verb-table";
import { RANGE_VIEWS, type RangeView } from "../../packages/contracts";

const repoRoot = resolve(import.meta.dir, "../..");
const COMPONENTS_OF_THE_PAGE = 88;
const NOT_BUILT = ["prototype-bar", "components-legend"];

interface ParityRow {
	component: string;
	data: string;
	command: string;
}

function parityRows(): ParityRow[] {
	return readFileSync(join(repoRoot, "docs/parity.md"), "utf8")
		.split(/\r?\n/)
		.flatMap((line) => {
			const cells = line.split("|").map((cell) => cell.trim());
			const component = /^`([a-z0-9-]+)`$/.exec(cells[1] ?? "")?.[1];
			return component
				? [{ component, data: cells[2] ?? "", command: cells[3] ?? "" }]
				: [];
		});
}

function sourceFiles(folder: string): string[] {
	return readdirSync(folder).flatMap((name) => {
		const path = join(folder, name);
		if (statSync(path).isDirectory())
			return name === "node_modules" ? [] : sourceFiles(path);
		return /\.tsx?$/.test(name) ? [path] : [];
	});
}

/** The names the page marks with `data-component="…"`. */
function componentsOfThePage(): string[] {
	const names = new Set<string>();
	for (const file of sourceFiles(join(repoRoot, "apps/page/src")))
		for (const found of readFileSync(file, "utf8").matchAll(
			/data-component=\{?["']([a-z0-9-]+)["']/g,
		))
			if (found[1]) names.add(found[1]);
	return [...names];
}

test("the table has one row per shipped component, the prototype's own tools left out", () => {
	const names = parityRows().map((row) => row.component);
	expect(new Set(names).size).toBe(names.length);
	expect(names).toHaveLength(COMPONENTS_OF_THE_PAGE);
	for (const tool of NOT_BUILT) expect(names).not.toContain(tool);
});

test("every data-component name in apps/page is a row of the table", () => {
	const inTable = new Set(parityRows().map((row) => row.component));
	const missing = componentsOfThePage().filter((name) => !inTable.has(name));
	expect(missing).toEqual([]);
});

test("a row is chrome or names a command whose verb and flags its --help lists", () => {
	for (const row of parityRows()) {
		if (row.command === "—") {
			expect(row.data).toBe("no data (chrome)");
			continue;
		}
		const command = row.command.replace(/`/g, "");
		expect(command.startsWith("gbench"), `${row.component}: ${command}`).toBe(
			true,
		);
		const typed = command.split(/\s+/).slice(1);
		const verb = typed[0]?.startsWith("--") || !typed[0] ? "" : typed[0];
		const parsed = parseCommand(verb ? [verb] : []);
		if (!("entry" in parsed))
			throw new Error(`${row.component}: no verb ${verb}`);
		const help = verbHelpText(parsed.entry);
		// every verb takes --json (verb-table.ts)
		for (const flag of typed.filter(
			(word) => word.startsWith("--") && word !== "--json",
		))
			expect(help, `${row.component}: ${flag}`).toContain(flag);
	}
});

test("over a time, every view of the Runs page is one form of `gbench show '@today'`, in its --help and in the table's page", () => {
	const flagOf: Record<RangeView, string> = {
		runs: "'@today'",
		client: "--client",
		state: "--state",
		// the same rows: one per model call
		calls: "--cost",
		cost: "--cost",
		cache: "--cache",
		store: "--store",
		graph: "--graph <id>",
	};
	const parsed = parseCommand(["show"]);
	const help = "entry" in parsed ? verbHelpText(parsed.entry) : "";
	const form = help.split("\n").find((line) => line.includes("'@today'")) ?? "";
	const said = readFileSync(join(repoRoot, "docs/parity.md"), "utf8")
		.split("\n")
		.find((line) => line.startsWith("Over a time"));
	for (const view of RANGE_VIEWS) {
		expect(form, view).toContain(flagOf[view]);
		expect(said, view).toContain(flagOf[view]);
	}
});
