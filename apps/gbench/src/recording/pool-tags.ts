// The pool's tags (store-capture §3a, CLI decision 8): gbench.json's `"tags": "./case-tags.mjs"`, a project program given
// `({ input, seed })` that returns a few `key:value` tags. Run once per entry, in its own process, once its root's run is
// over and a read brings no more lines of it (its seed whole); kept with the entry under a hash of the program, the input and the seed, which
// a duplicate shares and takes the tags of, so only a changed program runs it again. The bench infers nothing of its own.
// The program may answer `{ tags, description }` instead (sequential-testing §8 Q15): the description, one line of the
// business case, is kept with the entry and once for its case (`case_descriptions`), the label a case is shown by.
// Each entry keeps what gave its tags, the program's mark and the tagging rule's version (T52): on open, an entry kept
// under another of either is re-tagged from its whole seed, said once; an experiment already started keeps its cases.
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import type { RootEnd } from "../calls";
import { runScript, type ScriptInputAsked } from "../lib/check-scripts";
import { selfCommand } from "../lib/self-command";
import type { EntryRecord, Records, TagsGiven } from "../records";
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

/**
 * How entries are tagged, raised when that is fixed so the entries kept under the old rule are re-tagged (T52).
 * 2: once the root's seed is whole (T47 item 4, aa9c9f49); before, a racy read could tag on half of it.
 */
const TAGGING_RULE = 2;

/** The program's last mark per records opened (`""` none), to see it change between ticks: none yet is an open. */
const lastMarks = new WeakMap<Records, string>();
/**
 * The roots still filling their seed, per project, and whether their run was over at the last read. A root is tagged by a
 * read that brings none of its lines after one that saw its run over: a pause inside a run (a model call) settles nothing,
 * nor does a verb's read right after the intake's (T47 item 4).
 */
const filling = new Map<string, Map<string, boolean>>();

/** Per project, where each root whose hook says its end stands (T67b), until it settles. */
const endsSaid = new Map<string, Map<string, RootEnd>>();

/**
 * How long a root's run row may be missing while its run still goes on, for a hook from before T67b, which says no end:
 * the bench's start names its run within 15 s (runs' `RUN_START_LIMIT_MS`), the watch records any other at its next 1 s
 * tick (T67).
 */
const RUN_ROW_DUE_MS = 20_000;

/**
 * Whether the root's run is over: once its hook's `root_ended` line is read, whatever rows exist (T67b). From an older
 * hook, a server run once its server says it ended; one with no run row yet is still starting (the hook writes its
 * first lines before the bench records the run), over only once its row is past due: a root read then, its model call
 * a pause with no lines, was tagged on half its seed and again once whole (T67).
 */
function isOver(
	records: Records,
	root: string,
	ended: RootEnd | undefined,
): boolean {
	if (ended) return ended !== "running";
	const entry = records.entries.get(root);
	const run = entry ? records.runs.ofRunId(entry.runId) : undefined;
	if (!run)
		return !entry || Date.now() - Date.parse(entry.startedAt) > RUN_ROW_DUE_MS;
	return run.status !== "pending" && run.status !== "running";
}
/** When each project's program was last looked at by a read that brought nothing to tag: a change is seen within this. */
const idleLookedAt = new Map<string, number>();
const IDLE_PROGRAM_LOOK_MS = 5_000;

/**
 * Tags the entries of the roots that settled (above), and every kept entry when the program
 * changed since the last call: those whose hash moved, in one run of the program; an entry whose hash another was
 * tagged under takes its tags (a duplicate). A throw or an answer that is no list of tags keeps no tag, said by none.
 */
export function tagEntries(
	records: Records,
	touched: ReadonlySet<string>,
	ended: ReadonlyMap<string, RootEnd> = new Map(),
): void {
	const { folder } = records.project;
	const roots = filling.get(folder) ?? new Map<string, boolean>();
	filling.set(folder, roots);
	const said = endsSaid.get(folder) ?? new Map<string, RootEnd>();
	endsSaid.set(folder, said);
	for (const [root, end] of ended) said.set(root, end);
	// a root whose process stopped brings no more lines: settled at once, on the seed it had
	const stopped = [...roots.keys()].filter(
		(root) => said.get(root) === "stopped",
	);
	const settled = [...roots].flatMap(([root, wasOver]) =>
		(wasOver && !touched.has(root)) || stopped.includes(root) ? [root] : [],
	);
	for (const root of settled) {
		roots.delete(root);
		said.delete(root);
	}
	for (const root of new Set([...touched, ...roots.keys()]))
		roots.set(root, isOver(records, root, said.get(root)));
	// a read with nothing to tag looks for a changed program once in a few seconds, not each second (T19); an open looks
	if (lastMarks.has(records) && !touched.size && !settled.length) {
		const now = performance.now();
		const looked = idleLookedAt.get(folder) ?? Number.NEGATIVE_INFINITY;
		if (now - looked < IDLE_PROGRAM_LOOK_MS) return;
		idleLookedAt.set(folder, now);
	}
	const program = tagsProgramOf(folder);
	const changed = lastMarks.get(records) !== program?.mark;
	lastMarks.set(records, program?.mark ?? "");
	if (!program) return;
	const entries: EntryRecord[] = changed
		? records.entries.kept().filter((entry) => !roots.has(entry.root))
		: [
				...settled.flatMap((root) =>
					records.entries.ofRoot(root).filter((entry) => !entry.replay),
				),
				...untaggedOf(records, roots),
			];
	const retagged = taggedNow(records, program, entries);
	retaggedUnsaid(records, retagged.get(PROGRAM_CHANGED) ?? 0);
	if (stopped.length)
		records.activity.add({
			kind: "event",
			act: false,
			text: `${stopped.length} case${stopped.length === 1 ? "" : "s"} tagged on the seed it had: its server stopped before it ended`,
		});
	const count = [...retagged.values()].reduce((sum, each) => sum + each, 0);
	if (count)
		records.activity.add({
			kind: "event",
			act: false,
			text: `${count} case${count === 1 ? "" : "s"} re-tagged: ${[...retagged.keys()].join(" / ")}`,
		});
}

/**
 * The entries tagged by the program as it is now, those whose hash moved, in one run of it; an entry whose hash another
 * was tagged under takes its tags (a duplicate). How many re-tagged, by why.
 */
function taggedNow(
	records: Records,
	program: { file: string; mark: string },
	entries: readonly EntryRecord[],
): Map<string, number> {
	const by = { program: program.mark, rule: TAGGING_RULE };
	// one program call per hash: an entry and its duplicates, here or tagged before, share its tags
	const due = new Map<string, EntryRecord[]>();
	const retagged = new Map<string, number>();
	for (const entry of new Map(
		entries.map((each) => [each.entry, each]),
	).values()) {
		const tagsHash = tagsHashOf(program.mark, records.entries.hashesOf(entry));
		const ruleFixed = entry.taggedBy?.rule !== TAGGING_RULE;
		if (entry.tagsHash === tagsHash && !ruleFixed) continue;
		const why = ruleFixed
			? "tagging rule fixed"
			: entry.taggedBy?.program !== program.mark && PROGRAM_CHANGED;
		if (entry.tags && why) retagged.set(why, (retagged.get(why) ?? 0) + 1);
		const known = records.entries.tagsUnder(tagsHash, TAGGING_RULE);
		if (known) keepTagsGiven(records, entry.entry, known, tagsHash, by);
		else due.set(tagsHash, [...(due.get(tagsHash) ?? []), entry]);
	}
	tagAll(records, program.file, due, by);
	return retagged;
}

/**
 * T131: the kept cases a changed case-tags script (its bytes, never its time) tagged otherwise, re-tagged now, before a
 * dry run reads the pool; kept unsaid like those the bench's own reads re-tag, for the answer that says them.
 */
export function retagForChangedProgram(records: Records): void {
	const program = tagsProgramOf(records.project.folder);
	if (!program) return;
	const stale = records.entries
		.kept()
		.filter((entry) => entry.tags && entry.taggedBy?.program !== program.mark);
	if (stale.length)
		retaggedUnsaid(
			records,
			taggedNow(records, program, stale).get(PROGRAM_CHANGED) ?? 0,
		);
}

/** How many cases a changed program re-tagged that no answer said yet, taken by the one that says them (V5-7): once. */
export function takeRetaggedUnsaid(records: Records): number {
	const unsaid = Number(records.meta.get(RETAGGED_UNSAID_KEY) ?? 0);
	if (unsaid) records.meta.set(RETAGGED_UNSAID_KEY, "0");
	return unsaid;
}

const PROGRAM_CHANGED = "tags program changed";
/** The cases re-tagged for a changed program that no dry run has said yet (T131 reopened). */
const RETAGGED_UNSAID_KEY = "retagged-unsaid";

function retaggedUnsaid(records: Records, count: number): void {
	if (!count) return;
	const before = Number(records.meta.get(RETAGGED_UNSAID_KEY) ?? 0);
	records.meta.set(RETAGGED_UNSAID_KEY, String(before + count));
}

/**
 * T115: every kept case is tagged; one no settled read tagged (its root's end never read in this instance's life, its
 * lines taken in by another read) catches up at the next, never while its root still fills.
 */
const untaggedOf = (
	records: Records,
	filling: ReadonlyMap<string, boolean>,
): EntryRecord[] =>
	records.entries.untagged().filter((entry) => !filling.has(entry.root));

/** Runs the program once per hash due, on its first entry's input and seed, and keeps its tags on every entry of it. */
function tagAll(
	records: Records,
	file: string,
	due: Map<string, EntryRecord[]>,
	by: NonNullable<EntryRecord["taggedBy"]>,
): void {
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
	const ran = runScript(file, inputs, selfCommand());
	for (const [at, [tagsHash, same]] of [...due].entries()) {
		const given = tagsGivenOf("answers" in ran ? ran.answers[at] : undefined);
		for (const entry of same)
			keepTagsGiven(records, entry.entry, given, tagsHash, by);
	}
}

/** The program's answer read: a list of tags, or `{ tags, description }`; anything that is no tag or no text, none. */
function tagsGivenOf(answer: unknown): TagsGiven {
	const { tags, description } = Array.isArray(answer)
		? { tags: answer, description: undefined }
		: ((answer ?? {}) as { tags?: unknown; description?: unknown });
	const line =
		typeof description === "string"
			? description.replace(/\s+/g, " ").trim()
			: "";
	return {
		tags: Array.isArray(tags)
			? tags.filter(
					(tag): tag is string => typeof tag === "string" && TAG.test(tag),
				)
			: [],
		...(line ? { description: line } : {}),
	};
}

/** Its tags on the entry, and its description kept for the case the first time one is given (never replaced). */
function keepTagsGiven(
	records: Records,
	entry: string,
	given: TagsGiven,
	tagsHash: string,
	by: NonNullable<EntryRecord["taggedBy"]>,
): void {
	records.entries.setTags(entry, given, tagsHash, by);
	if (given.description)
		records.caseDescriptions.keep("case", entry, given.description, "tags");
}
