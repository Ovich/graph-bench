// `--set '<file>:<path>=<value>'` and `--patch` (call-labs#D20): edits written to a lab's files before its snapshot,
// in memory first so `--dry` writes nothing.
import {
	fileOfSpan,
	type LabFiles,
	type WrittenBody,
} from "./reading/lab-files";

/** A `--patch` fragment: `old` found exactly once in the block at `at`, replaced by `new`. */
interface PatchFragment {
	at: string;
	old: string;
	new: string;
}

function setValueAt(target: unknown, path: string[], value: unknown): unknown {
	const [key, ...rest] = path;
	if (key === undefined) return value;
	const object =
		target && typeof target === "object" && !Array.isArray(target)
			? (target as Record<string, unknown>)
			: {};
	return { ...object, [key]: setValueAt(object[key], rest, value) };
}

/** `params.json:max_tokens=300`: the value read as JSON, else as a string. */
function filesSet(files: LabFiles, typed: string): LabFiles | string {
	const match = /^([^:]+\.json):([^=]+)=(.*)$/s.exec(typed);
	if (!match?.[1] || !match[2] || match[3] === undefined)
		return `--set takes '<file>.json:<path>=<value>', not ${typed}`;
	const [, file, path, valueText] = match;
	const text = files[file];
	if (text === undefined) return `--set: no file ${file} in the lab`;
	let value: unknown;
	try {
		value = JSON.parse(valueText);
	} catch {
		value = valueText;
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return `--set: ${file} is not JSON`;
	}
	return {
		...files,
		[file]: `${JSON.stringify(setValueAt(parsed, path.split("."), value), null, 2)}\n`,
	};
}

function fragmentsOf(text: string): PatchFragment[] | string {
	try {
		const parsed = JSON.parse(text) as unknown;
		const list = Array.isArray(parsed) ? parsed : [parsed];
		if (
			list.every(
				(item) =>
					typeof item?.at === "string" &&
					typeof item?.old === "string" &&
					typeof item?.new === "string",
			)
		)
			return list as PatchFragment[];
	} catch {}
	return '--patch takes [{"at": "messages[0].content[0]", "old": "…", "new": "…"}]';
}

function filesPatched(
	files: LabFiles,
	parent: WrittenBody,
	text: string,
): LabFiles | string {
	const fragments = fragmentsOf(text);
	if (typeof fragments === "string") return fragments;
	const patched = { ...files };
	for (const fragment of fragments) {
		const span = parent.spans.find((each) => each.address === fragment.at);
		const file = span ? fileOfSpan(span) : undefined;
		const held = file === undefined ? undefined : patched[file];
		if (file === undefined || held === undefined)
			return `--patch: no block ${fragment.at} in the lab`;
		const count = held.split(fragment.old).length - 1;
		if (count !== 1)
			return `--patch: "${fragment.old}" is found ${count} times in ${fragment.at}, not once`;
		patched[file] = held.replace(fragment.old, () => fragment.new);
	}
	return patched;
}

/** The files with `--set` and `--patch` applied, or why not. */
export function editedFiles(
	files: LabFiles,
	parent: WrittenBody,
	edits: { set?: string; patch?: string },
): LabFiles | string {
	let edited: LabFiles | string = files;
	if (edits.set !== undefined) edited = filesSet(edited, edits.set);
	if (typeof edited === "string" || edits.patch === undefined) return edited;
	return filesPatched(edited, parent, edits.patch);
}
