// A lab's files (call-labs#D12): one per block named by its address, `params.json`, `tools.json`, `format.json`,
// written as raw bytes; read back, compared with the variant they started from, and hashed into a snapshot.
import { createHash } from "node:crypto";
import type { LabChangeKind, LabFileChange } from "@graph-bench/contracts";
import {
	BLOCK_KEYS,
	FORMAT_FILE,
	MISSING_IN_STREAM,
	PARAMS_FILE,
	TOOLS_FILE,
} from "./consts";
import {
	type BlockSpan,
	type BodyChange,
	type SpannedBody,
	textLiteral,
	topLevelValues,
} from "./request-body";

/** A lab's files by name, their bytes as text (UTF-8, newlines as written). */
export type LabFiles = Record<string, string>;

/** A body, its spans and the files it was written as: a variant, or the recorded call. */
export interface WrittenBody extends SpannedBody {
	files: LabFiles;
}

/** A block's type as the server sent it, in a file name only when it is a plain word (SECURITY.md). */
const PLAIN_BLOCK_TYPE = /^[a-z_]{1,40}$/;

/** `messages[0].content[0].user.md`, `system[0].system.md`, `messages[1].content[0].tool_use.json`; any other type `….block.json`. */
export function fileOfSpan(span: BlockSpan): string {
	if (span.type === "text") return `${span.address}.${span.role}.md`;
	const type = PLAIN_BLOCK_TYPE.test(span.type) ? span.type : "block";
	return `${span.address}.${type}.json`;
}

const isMissing = (value: unknown): boolean =>
	typeof value === "string" && value.startsWith("missing: ");

const jsonText = (value: unknown): string =>
	`${JSON.stringify(value, null, 2)}\n`;

function sliceOf(body: SpannedBody, span: BlockSpan): string {
	return body.body.subarray(span.start, span.end).toString("utf8");
}

/** The files a body is written as (call-labs#D12): its blocks, its parameters, its tools and format or "missing". */
export function filesOfBody(
	body: SpannedBody,
	absent: string = MISSING_IN_STREAM,
): LabFiles {
	const files: LabFiles = {};
	for (const span of body.spans) {
		const value = JSON.parse(sliceOf(body, span));
		files[fileOfSpan(span)] =
			span.type === "text" ? String(value) : jsonText(value);
	}
	const { tools, output_config, ...rest } = topLevelValues(body.body);
	const { format, ...outputRest } = (output_config ?? {}) as Record<
		string,
		unknown
	>;
	const params: Record<string, unknown> = Object.fromEntries(
		Object.entries(rest).filter(([key]) => !BLOCK_KEYS.includes(key)),
	);
	params.tool_choice ??= absent;
	// call-labs#D2: thinking and effort each marked when the stream did not carry it; effort in output_config (D12)
	params.thinking ??= absent;
	params.output_config = {
		...outputRest,
		effort: outputRest.effort ?? absent,
	};
	files[PARAMS_FILE] = jsonText(params);
	files[TOOLS_FILE] = jsonText(tools ?? absent);
	files[FORMAT_FILE] = jsonText(format ?? absent);
	return files;
}

/** The files still "missing", left out of what is sent (call-labs §6: "sent without: tools.json"). */
export function missingFiles(files: LabFiles): string[] {
	return [TOOLS_FILE, FORMAT_FILE].filter((file) =>
		isMissing(parsedOr(files[file])),
	);
}

/** `params.json`'s keys still "missing". */
export function missingParams(files: LabFiles): string[] {
	return Object.entries(flatParams(parsedOr(files[PARAMS_FILE])))
		.filter(([, value]) => isMissing(value))
		.map(([key]) => key);
}

/** `params.json` one level flat: `output_config`'s keys as `output_config.<key>`. */
function flatParams(params: unknown): Record<string, unknown> {
	if (!params || typeof params !== "object") return {};
	const { output_config, ...rest } = params as Record<string, unknown>;
	const output =
		output_config && typeof output_config === "object" ? output_config : {};
	return {
		...rest,
		...Object.fromEntries(
			Object.entries(output).map(([key, value]) => [
				`output_config.${key}`,
				value,
			]),
		),
	};
}

/** An object with its "missing" keys left out (what is sent, D2). */
function withoutMissing(value: unknown): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries((value ?? {}) as Record<string, unknown>).filter(
			([, each]) => !isMissing(each),
		),
	);
}

function parsedOr(text: string | undefined): unknown {
	if (text === undefined) return undefined;
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

/** A JSON file that does not parse, named for the refusal. */
export class UnreadableLabFile extends Error {}

function parsedFile(files: LabFiles, file: string): unknown {
	const text = files[file] ?? "";
	try {
		return JSON.parse(text);
	} catch (error) {
		throw new UnreadableLabFile(
			`${file} is not JSON: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
}

/** The top-level keys the files make: `params.json`'s, `tools`, `output_config` merged with `format.json` (D12). */
function topLevelOfFiles(files: LabFiles): Record<string, unknown> {
	const params = parsedFile(files, PARAMS_FILE) as Record<string, unknown>;
	const tools = parsedFile(files, TOOLS_FILE);
	const format = parsedFile(files, FORMAT_FILE);
	const top: Record<string, unknown> = Object.fromEntries(
		Object.entries(params ?? {}).filter(
			([key, value]) => !isMissing(value) && key !== "betas",
		),
	);
	const output = withoutMissing(top.output_config);
	if (Object.keys(output).length) top.output_config = output;
	else delete top.output_config;
	if (!isMissing(tools)) top.tools = tools;
	if (!isMissing(format))
		top.output_config = {
			...((top.output_config as object | undefined) ?? {}),
			format,
		};
	return top;
}

/** The betas `params.json` names (call-labs#D10), sent as a header, never in the body. */
export function betasOf(files: LabFiles): string[] {
	const params = parsedOr(files[PARAMS_FILE]) as { betas?: unknown };
	return Array.isArray(params?.betas) ? params.betas.map(String) : [];
}

/** How a file changed: a fill of a part the stream did not carry (D14), line endings, whitespace, or its text (call-labs#D3). */
export function changeKindOf(before: string, after: string): LabChangeKind {
	if (isMissing(parsedOr(before))) return "fill";
	if (before.replace(/\r\n/g, "\n") === after.replace(/\r\n/g, "\n"))
		return "line endings only";
	if (before.replace(/\s+/g, "") === after.replace(/\s+/g, ""))
		return "whitespace only";
	return "text";
}

/** A file's line endings: all `\r\n`, all `\n`, or a mix (or none to tell). */
function endingsOf(text: string): "crlf" | "lf" | "mixed" {
	const crlf = (text.match(/\r\n/g) ?? []).length;
	const all = (text.match(/\n/g) ?? []).length;
	return crlf === 0 ? "lf" : crlf === all ? "crlf" : "mixed";
}

/**
 * The agent's edited files in the line endings their parent had: an editor that writes `\r\n` into an `\n` file would
 * otherwise send every line changed. A file whose only change is its endings was changed on purpose, and stays.
 */
export function keptEndings(parent: LabFiles, current: LabFiles): LabFiles {
	return Object.fromEntries(
		Object.entries(current).map(([file, text]) => {
			const before = parent[file];
			if (before === undefined || changeKindOf(before, text) !== "text")
				return [file, text];
			const style = endingsOf(before);
			if (style === "mixed" || endingsOf(text) === style) return [file, text];
			const lf = text.replace(/\r\n/g, "\n");
			return [file, style === "lf" ? lf : lf.replace(/\n/g, "\r\n")];
		}),
	);
}

/** The files that changed against the variant they started from. */
export function fileChangesOf(
	parent: LabFiles,
	current: LabFiles,
): LabFileChange[] {
	return [...new Set([...Object.keys(parent), ...Object.keys(current)])]
		.filter((file) => current[file] !== parent[file])
		.map((file) => ({
			file,
			change:
				parent[file] === undefined
					? "text"
					: changeKindOf(parent[file], current[file] ?? ""),
			edit: editKeyOf(file, parent[file], current[file]),
		}));
}

/** The same file given the same text in place of the same text; of `params.json`, its changed keys alone. */
function editKeyOf(
	file: string,
	before: string | undefined,
	after: string | undefined,
): string {
	const from = flatParams(parsedOr(before));
	const to = flatParams(parsedOr(after));
	const edit =
		file === PARAMS_FILE
			? [...new Set([...Object.keys(from), ...Object.keys(to)])]
					.sort()
					.filter(
						(key) => JSON.stringify(from[key]) !== JSON.stringify(to[key]),
					)
					.map((key) => [key, from[key] ?? null, to[key] ?? null])
			: [before ?? null, after ?? null];
	return createHash("sha256")
		.update(JSON.stringify([file, edit]))
		.digest("hex")
		.slice(0, 16);
}

/** Only parts the stream did not carry were filled: the match check runs again (call-labs#D16). */
export function onlyFills(
	parent: LabFiles,
	current: LabFiles,
	changes: LabFileChange[],
): boolean {
	if (changes.length === 0) return false;
	return changes.every((change) => {
		if (change.file === TOOLS_FILE || change.file === FORMAT_FILE)
			return isMissing(parsedOr(parent[change.file]));
		if (change.file !== PARAMS_FILE) return false;
		const before = flatParams(parsedOr(parent[PARAMS_FILE]));
		const after = flatParams(parsedOr(current[PARAMS_FILE]));
		const changed = [
			...new Set([...Object.keys(before), ...Object.keys(after)]),
		].filter(
			(key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
		);
		return changed.every((key) => isMissing(before[key]));
	});
}

/** The body changes the files make against their parent (call-labs#D14): changed blocks, then changed keys. */
export function bodyChangesOf(
	parent: WrittenBody,
	current: LabFiles,
): BodyChange[] {
	const blocks = parent.spans.flatMap((span): BodyChange[] => {
		const file = fileOfSpan(span);
		const text = current[file];
		if (text === undefined || text === parent.files[file]) return [];
		const literal =
			span.type === "text"
				? textLiteral(text, sliceOf(parent, span))
				: JSON.stringify(parsedFile(current, file));
		return [{ kind: "block", address: span.address, literal }];
	});
	const before = Object.fromEntries(
		Object.entries(topLevelValues(parent.body)).filter(
			([key]) => !BLOCK_KEYS.includes(key),
		),
	);
	const after = topLevelOfFiles(current);
	const keys: BodyChange[] = [
		...Object.entries(after)
			.filter(
				([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key]),
			)
			.map(([key, value]): BodyChange => ({ kind: "key", key, value })),
		...Object.keys(before)
			.filter((key) => !(key in after))
			.map((key): BodyChange => ({ kind: "drop-key", key })),
	];
	return [...blocks, ...keys];
}

/** The snapshot of a lab's files: a hash of each file's name and bytes (call-labs#D14). */
export function snapshotOf(files: LabFiles): string {
	const hash = createHash("sha256");
	for (const file of Object.keys(files).sort())
		hash
			.update(file)
			.update("\0")
			.update(files[file] ?? "")
			.update("\0");
	return hash.digest("hex").slice(0, 16);
}
