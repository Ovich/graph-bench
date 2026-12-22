// The pool's tags (store-capture §3a, CLI decision 8): gbench.json's `"tags": "./case-tags.mjs"`, a project program given
// `({ input, seed })` that returns a few `key:value` tags. Run once per entry, in its own process, once a read brings no
// more lines of its root (its seed whole); kept with the entry under a hash of the program, the input and the seed, which
// a duplicate shares and takes the tags of, so only a changed program runs it again. The bench infers nothing of its own.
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
/** The roots the last read touched, per project: still filling their seed, tagged once a read touches them no more. */
const filling = new Map<string, ReadonlySet<string>>();
/** When each project's program was last looked at by a read that brought nothing to tag: a change is seen within this. */
const idleLookedAt = new Map<string, number>();
const IDLE_PROGRAM_LOOK_MS = 5_000;

/**
 * Tags the entries of the roots the last read touched and this one did not, and every kept entry when the program
 * changed since the last call: those whose hash moved, in one run of the program; an entry whose hash another was
 * tagged under takes its tags (a duplicate). A throw or an answer that is no list of tags keeps no tag, said by none.
 */
export function tagEntries(
	records: Records,
	touched: ReadonlySet<string>,
): void {
	const { folder } = records.project;
	const settled = [...(filling.get(folder) ?? [])].filter(
		(root) => !touched.has(root),
	);
	filling.set(folder, touched);
	// a read with nothing to tag looks for a changed program once in a few seconds, not each second (T19)
	if (!touched.size && !settled.length) {
		const now = performance.now();
		const looked = idleLookedAt.get(folder) ?? Number.NEGATIVE_INFINITY;
		if (now - looked < IDLE_PROGRAM_LOOK_MS) return;
		idleLookedAt.set(folder, now);
	}
	const program = tagsProgramOf(folder);
	if (!program) return;
	const changed = lastMarks.get(folder) !== program.mark;
	lastMarks.set(folder, program.mark);
	const entries: EntryRecord[] = changed
		? records.entries.kept().filter((entry) => !touched.has(entry.root))
		: settled.flatMap((root) =>
				records.entries.ofRoot(root).filter((entry) => !entry.replay),
			);
	// one program call per hash: an entry and its duplicates, here or tagged before, share its tags
	const due = new Map<string, EntryRecord[]>();
	for (const entry of entries) {
		const tagsHash = tagsHashOf(program.mark, records.entries.hashesOf(entry));
		if (entry.tagsHash === tagsHash) continue;
		const known = records.entries.tagsUnder(tagsHash);
		if (known) records.entries.setTags(entry.entry, known, tagsHash);
		else due.set(tagsHash, [...(due.get(tagsHash) ?? []), entry]);
	}
	if (!due.size) return;
	const inputs = [...due.values()].map(
		([entry]) =>
			({
				nodes: [],
				sources: null,
				arg: "",
				wanted: "*",
				input: entry?.input,
				seed: entry ? records.entries.seedOf(entry).items : [],
			}) as ScriptInputAsked,
	);
	const ran = runScript(program.file, inputs, selfCommand());
	for (const [at, [tagsHash, same]] of [...due].entries()) {
		const answer = "answers" in ran ? ran.answers[at] : undefined;
		const tags = Array.isArray(answer)
			? answer.filter(
					(tag): tag is string => typeof tag === "string" && TAG.test(tag),
				)
			: [];
		for (const entry of same)
			records.entries.setTags(entry.entry, tags, tagsHash);
	}
}
