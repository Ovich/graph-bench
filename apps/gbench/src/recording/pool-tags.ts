// The pool's tags (store-capture §3a, CLI decision 8): gbench.json's `"tags": "./case-tags.mjs"`, a project program given
// `({ input, seed })` that returns a few `key:value` tags. Run once per entry, as it is kept, in its own process; kept
// with the entry under a hash of the program, the input and the seed, so a changed program, or a seed still filling,
// runs it again. The bench infers nothing of its own.
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { runScript, type ScriptInputAsked } from "../lib/check-scripts";
import { selfCommand } from "../lib/self-command";
import type { EntryRecord, Records } from "../records";
import { scriptMarkOf } from "../records";
import { Versions } from "../versions";

/** `key:value`, nothing else: what a tag is. */
const TAG = /^[^:\s]+:\S.*$/;

/** The tags program's file, and its bytes in one word; none when gbench.json names none or it is not there. */
function tagsProgramOf(
	folder: string,
): { file: string; mark: string } | undefined {
	let place: ReturnType<typeof Versions.placeOf>;
	try {
		place = Versions.placeOf(folder);
	} catch {
		return undefined;
	}
	if (!place.config.tags) return undefined;
	const file = resolve(place.folder, place.config.tags);
	const mark = scriptMarkOf(file);
	return mark ? { file, mark } : undefined;
}

const tagsHashOf = (
	mark: string,
	hashes: { inputHash: string; snapshotHash: string },
) =>
	createHash("sha256")
		.update(`${mark}/${hashes.inputHash}/${hashes.snapshotHash}`)
		.digest("hex")
		.slice(0, 16);

/** The program's last mark per project, to see it change between ticks. */
const lastMarks = new Map<string, string>();

/**
 * Tags the entries of these roots, and every kept entry when the program changed since the last call: those whose
 * hash moved, in one run of the program. A throw or an answer that is no list of tags keeps no tag, said by none.
 */
export function tagEntries(records: Records, roots: ReadonlySet<string>): void {
	const program = tagsProgramOf(records.project.folder);
	if (!program) return;
	const changed = lastMarks.get(records.project.folder) !== program.mark;
	lastMarks.set(records.project.folder, program.mark);
	const entries: EntryRecord[] = changed
		? records.entries.kept()
		: [...roots].flatMap((root) =>
				records.entries.ofRoot(root).filter((entry) => !entry.replay),
			);
	const due = entries.flatMap((entry) => {
		const tagsHash = tagsHashOf(program.mark, records.entries.hashesOf(entry));
		return entry.tagsHash === tagsHash ? [] : [{ entry, tagsHash }];
	});
	if (!due.length) return;
	const inputs = due.map(
		({ entry }) =>
			({
				nodes: [],
				sources: null,
				arg: "",
				wanted: "*",
				input: entry.input,
				seed: records.entries.seedOf(entry).items,
			}) as ScriptInputAsked,
	);
	const ran = runScript(program.file, inputs, selfCommand());
	for (const [at, { entry, tagsHash }] of due.entries()) {
		const answer = "answers" in ran ? ran.answers[at] : undefined;
		const tags = Array.isArray(answer)
			? answer.filter(
					(tag): tag is string => typeof tag === "string" && TAG.test(tag),
				)
			: [];
		records.entries.setTags(entry.entry, tags, tagsHash);
	}
}
