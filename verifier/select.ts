// bun verifier/select.ts <base>..<head>: the flows of FLOWS.md whose Surfaces globs match a file the range changed
// (verifier-kit "How a verifier picks"). One line a flow, the files that matched beside it.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { git } from "../apps/gbench/src/lib/git";

export interface CatalogueFlow {
	id: string;
	title: string;
	surfaces: string[];
}

export interface TouchedFlow {
	flow: CatalogueFlow;
	changedFiles: string[];
}

const FLOW_HEADING = /^## (F-[\w-]+): (.+)$/;
/** `- **Surfaces:** `a/**`, `b.ts``: the globs, each in backticks. */
const SURFACES_LINE = /^- \*\*Surfaces:\*\* (.*)$/;
const GLOB_IN_BACKTICKS = /`([^`]+)`/g;

/** Each `## F-<id>: <title>` section of a FLOWS.md text with its `Surfaces:` globs. */
export function flowsOfCatalogue(catalogueText: string): CatalogueFlow[] {
	const flows: CatalogueFlow[] = [];
	for (const line of catalogueText.split(/\r?\n/)) {
		const heading = FLOW_HEADING.exec(line);
		if (heading?.[1] && heading[2]) {
			flows.push({ id: heading[1], title: heading[2], surfaces: [] });
			continue;
		}
		const surfaces = SURFACES_LINE.exec(line);
		const current = flows.at(-1);
		if (surfaces?.[1] !== undefined && current)
			current.surfaces = [...surfaces[1].matchAll(GLOB_IN_BACKTICKS)].flatMap(
				(glob) => glob[1] ?? [],
			);
	}
	return flows;
}

/** The flows a change touched, in catalogue order, each with the changed files its surfaces matched. */
export function flowsTouchedBy(
	flows: CatalogueFlow[],
	changedFiles: string[],
): TouchedFlow[] {
	return flows.flatMap((flow) => {
		const globs = flow.surfaces.map((surface) => new Bun.Glob(surface));
		const matched = changedFiles.filter((file) =>
			globs.some((glob) => glob.match(file)),
		);
		return matched.length ? [{ flow, changedFiles: matched }] : [];
	});
}

function changedFilesOf(repository: string, range: string): string[] {
	const { isDone, output, refusal } = git(
		repository,
		"diff",
		"--name-only",
		range,
	);
	if (!isDone) {
		console.error(`select: git diff ${range}: ${refusal.trim()}`);
		process.exit(2);
	}
	return output.split("\n").filter(Boolean);
}

if (import.meta.main) {
	const range = process.argv[2];
	if (!range?.includes("..")) {
		console.error("usage: bun verifier/select.ts <base>..<head>");
		process.exit(2);
	}
	const repository = resolve(import.meta.dir, "..");
	const flows = flowsOfCatalogue(
		readFileSync(join(import.meta.dir, "FLOWS.md"), "utf8"),
	);
	const changedFiles = changedFilesOf(repository, range);
	const touched = flowsTouchedBy(flows, changedFiles);
	for (const { flow, changedFiles: matched } of touched) {
		const shown = matched.slice(0, 3).join(", ");
		const more = matched.length > 3 ? ` +${matched.length - 3} more` : "";
		console.log(`${flow.id}  ${flow.title}  (${shown}${more})`);
	}
	console.log(
		`${touched.length} of ${flows.length} flows touched by ${changedFiles.length} changed files in ${range}`,
	);
}
