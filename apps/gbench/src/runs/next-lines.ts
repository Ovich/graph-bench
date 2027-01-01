// `next:` lines of the runs feature (D15, fixes#D7, D10): built from the graph's state; runnable lines by lib/command-lines.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CacheReading } from "../cache/reading";
import { Discovery, inputSkeletonOf } from "../discovery";
import { gbenchLine } from "../lib/command-lines";
import type { VerbContext } from "../lib/verb-handler";
import type { Records, RunRow } from "../records";
import { EXAMPLES_DIR } from "./consts";
import type { FolderRuns } from "./folder-runs";

/** D15, v1-F3: JSON goes through a file; the line is a hint (it starts with words), its path the agent's to choose. */
export function fileHint(
	verbAndTarget: string,
	fileFlag: "--input-file" | "--value-file",
): string {
	return `give JSON from a file: gbench ${verbAndTarget} ${fileFlag} <path>`;
}

/** first-release#D29: a skeleton's placeholder still in the input; its value is the agent's to write before the run. */
export function writeFirstHint(
	graphId: string,
	placeholderPath: string,
): string {
	return `write ${placeholderPath} first, then ${fileHint(`run ${graphId}`, "--input-file")}`;
}

/**
 * C3 #11: an input '@example' or '@last' took that still holds a skeleton's placeholder: the skeleton's file to fill, the
 * input written there when none is (an edit already there is kept), and the line that runs it once filled.
 */
export function aliasSkeletonRefusal(
	context: VerbContext<Records>,
	graphId: string,
	input: unknown,
	placeholderPath: string,
): { why: string; next: string[] } {
	const folder = join(context.records.project.recordsFolder, EXAMPLES_DIR);
	const path = join(folder, `${graphId}.json`);
	if (!existsSync(path)) {
		mkdirSync(folder, { recursive: true });
		writeFileSync(path, `${JSON.stringify(input, null, 2)}\n`);
	}
	return {
		why: `the input still holds the skeleton's placeholder at ${placeholderPath}: a run took it unfilled\nfill: ${placeholderPath} in ${path}, then run the line`,
		next: [gbenchLine("run", graphId, "--input-file", path)],
	};
}

/** A graph's first run (fixes#D7): `--input '@example'` only when its example is buildable, else the skeleton's verb. */
export const firstRunLineOf = (
	runs: FolderRuns,
	graphId: string,
): Promise<string> =>
	Discovery.firstRunLine(runs.discovery, runs.records, graphId);

/** The skeleton's file under the records folder (fixes#D7): written once, an existing one kept with the agent's edits. */
interface SkeletonFile {
	path: string;
	kept: boolean;
	text: string;
	skeleton: unknown;
	required: string[];
}

export function skeletonFileOf(
	context: VerbContext<Records>,
	graphId: string,
	schema: unknown,
): SkeletonFile {
	const { skeleton, required } = inputSkeletonOf(schema);
	const folder = join(context.records.project.recordsFolder, EXAMPLES_DIR);
	const path = join(folder, `${graphId}.json`);
	if (existsSync(path)) {
		const text = readFileSync(path, "utf8");
		return { path, kept: true, text, skeleton, required };
	}
	const text = `${JSON.stringify(skeleton, null, 2)}\n`;
	mkdirSync(folder, { recursive: true });
	writeFileSync(path, text);
	return { path, kept: false, text, skeleton, required };
}

/** What an ended run's line says of its cache (fixes#D12): its share read when its calls carry markers; the lens when any call wrote or read. */
interface CacheEnd {
	words: string;
	next: string[];
}

export const NO_CACHE_END: CacheEnd = { words: "", next: [] };

export function cacheEndOf(
	context: VerbContext<Records>,
	row: RunRow,
): CacheEnd {
	const cache = CacheReading.ofRun(context, row);
	const marked = cache.calls.some((call) => call.markers.length > 0);
	const touched = cache.read > 0 || cache.written > 0;
	return {
		words:
			marked && cache.share !== null
				? ` · cache ${Math.round(cache.share * 100)}% read`
				: "",
		next: touched
			? [gbenchLine("show", `${row.graphId}/${row.name}`, "--cache")]
			: [],
	};
}

/**
 * A graph its server answers for but no longer lists: never "can't reach", and no `attach` line the instance would
 * refuse; `doctor --url` lists what the server serves, `attach` only as a template for the server that serves it now.
 */
export function noLongerServedOf(
	graphId: string,
	url: string,
): { why: string; next: string[] } {
	return {
		why: `${url} answers but no longer serves ${graphId}; gbench doctor lists what it serves`,
		next: [
			gbenchLine("doctor", "--url", url),
			`if another server serves it: gbench attach ${graphId} <url>`,
		],
	};
}
