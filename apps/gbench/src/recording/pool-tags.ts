// The pool's tags (store-capture §3a, CLI decision 8): gbench.json's `"tags": "./case-tags.mjs"`, a project program given
// `({ input, seed })` that returns a few `key:value` tags. Run once per entry, in its own process, once its root's run is
// over and a read brings no more lines of it (its seed whole); kept with the entry under a hash of the program, the input and the seed, which
// a duplicate shares and takes the tags of, so only a changed program runs it again. The bench infers nothing of its own.
// Each entry keeps what gave its tags, the program's mark and the tagging rule's version (T52): on open, an entry kept
// under another of either is re-tagged from its whole seed, said once; an experiment already started keeps its cases.
// A program that fails, answers no list of tags or is not there leaves its cases untagged, and says so (TAG-1).
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { RootEnd } from "../calls";
import { runScript, type ScriptInputAsked } from "../lib/check-scripts";
import { selfCommand } from "../lib/self-command";
import type { EntryRecord, Records } from "../records";
import { Versions } from "../versions";

/** `key:value`, nothing else: what a tag is. */
const TAG = /^[^:\s]+:\S.*$/;

interface TagsProgram {
	file: string;
	/** Its path as gbench.json has it. */
	named: string;
	/** Its text in one word. */
	mark: string;
}

/**
 * The tags program gbench.json names, or the path it names where no file is; none when it names none. In a work
 * folder, its checkout's (SH-5); two checkouts of one text are one program, whatever line ends git gave each.
 */
function tagsProgramNamed(
	records: Records,
): TagsProgram | { notThere: string } | undefined {
	let place: ReturnType<typeof Versions.placeOf>;
	try {
		place = Versions.placeOf(
			Versions.workFolders.ownerOf(records, records.project.folder),
		);
	} catch {
		return undefined;
	}
	if (!place.config.tags) return undefined;
	const named = place.config.tags.replace(/^\.\//, "");
	const file = resolve(place.folder, place.config.tags);
	if (!existsSync(file)) return { notThere: named };
	const text = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
	return { file, named, mark: hashOf(text).slice(0, 8) };
}

/** The program there is to run. */
function tagsProgramOf(records: Records): TagsProgram | undefined {
	const program = tagsProgramNamed(records);
	return program && "file" in program ? program : undefined;
}

const hashOf = (text: string) =>
	createHash("sha256").update(text).digest("hex");

const tagsHashOf = (
	mark: string,
	hashes: { inputHash: string; snapshotHash: string },
) => hashOf(`${mark}/${hashes.inputHash}/${hashes.snapshotHash}`).slice(0, 16);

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
 * tagged under takes its tags (a duplicate). A throw or an answer that is no list of tags keeps no tag, and is said
 * (`tagsFaultOf`).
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
	const named = tagsProgramNamed(records);
	if (named && "notThere" in named)
		faultHeard(records, notThereKey(named), notThereText(named));
	const program = named && "file" in named ? named : undefined;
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
	program: TagsProgram,
	entries: readonly EntryRecord[],
): Map<string, number> {
	const by = { program: program.mark, rule: TAGGING_RULE };
	// one program call per hash: an entry and its duplicates, here or tagged before, share its tags
	const due = new Map<string, EntryRecord[]>();
	const retagged = new Map<string, number>();
	// a program an older bench ran said nothing of what it could not tag: those are asked again, once
	const isHeard = program.mark in faultsHeard(records);
	for (const entry of new Map(
		entries.map((each) => [each.entry, each]),
	).values()) {
		const tagsHash = tagsHashOf(program.mark, records.entries.hashesOf(entry));
		const ruleFixed = entry.taggedBy?.rule !== TAGGING_RULE;
		const isAsBefore = entry.tagsHash === tagsHash && !ruleFixed;
		if (isAsBefore && (isHeard || entry.tags?.length)) continue;
		const why = ruleFixed
			? "tagging rule fixed"
			: entry.taggedBy?.program !== program.mark && PROGRAM_CHANGED;
		if (entry.tags && why) retagged.set(why, (retagged.get(why) ?? 0) + 1);
		const known = records.entries.tagsUnder(tagsHash, TAGGING_RULE);
		if (known && (isHeard || known.length))
			records.entries.setTags(entry.entry, known, tagsHash, by);
		else due.set(tagsHash, [...(due.get(tagsHash) ?? []), entry]);
	}
	tagAll(records, program, due, by);
	return retagged;
}

/**
 * T131: the kept cases a changed case-tags script (its bytes, never its time) tagged otherwise, re-tagged now, before
 * `start` reads the pool; kept unsaid like those the bench's own reads re-tag, for the answer that says them.
 */
export function retagForChangedProgram(records: Records): void {
	const program = tagsProgramOf(records);
	if (!program) return;
	const taggedOtherwise = records.entries
		.kept()
		.filter((entry) => entry.tags && entry.taggedBy?.program !== program.mark);
	if (taggedOtherwise.length)
		retaggedUnsaid(
			records,
			taggedNow(records, program, taggedOtherwise).get(PROGRAM_CHANGED) ?? 0,
		);
}

/** How many cases a changed program re-tagged that no answer said yet, taken by the one that says them (V5-7): once. */
export function takeRetaggedUnsaid(records: Records): number {
	const unsaid = Number(records.meta.get(RETAGGED_UNSAID_KEY) ?? 0);
	if (unsaid) records.meta.set(RETAGGED_UNSAID_KEY, "0");
	return unsaid;
}

const PROGRAM_CHANGED = "tags program changed";
/** The cases re-tagged for a changed program that no answer has said yet (T131 reopened). */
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
	program: TagsProgram,
	due: Map<string, EntryRecord[]>,
	by: NonNullable<EntryRecord["taggedBy"]>,
): void {
	if (!due.size) {
		faultHeard(records, program.mark);
		return;
	}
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
	const faults: string[] = [];
	for (const [at, [tagsHash, same]] of [...due].entries()) {
		const answer = "answers" in ran ? ran.answers[at] : { error: ran.failed };
		const tags = Array.isArray(answer) ? answer.filter(isTag) : [];
		const fault = faultText(program, answer);
		if (fault) faults.push(fault);
		for (const entry of same)
			records.entries.setTags(entry.entry, tags, tagsHash, by);
	}
	faultHeard(records, program.mark, faults[0]);
}

const isTag = (tag: unknown): tag is string =>
	typeof tag === "string" && TAG.test(tag);

/** How much of an answer or of an error is said. */
const SAID_MOST = 100;
const cut = (text: string): string =>
	text.length > SAID_MOST ? `${text.slice(0, SAID_MOST)}…` : text;

/** What is wrong with a program's answer on a case; none on a list of tags, an empty one too. */
function faultText(
	{ named }: TagsProgram,
	answer: unknown,
): string | undefined {
	if (Array.isArray(answer)) {
		const other = answer.filter((each) => !isTag(each));
		return other.length
			? `${named} answered ${cut(JSON.stringify(other[0]))}, which is no key:value: such tags are left out`
			: undefined;
	}
	const error = (answer as { error?: unknown } | null)?.error;
	if (typeof error === "string")
		return `${named} failed: ${cut(error.replace(/^failed: /, "").split("\n")[0] ?? "")}: the cases it fails on have no tag`;
	return `${named} answered ${answer == null ? "nothing" : cut(JSON.stringify(answer))}, not a list of key:value: such cases have no tag`;
}

const notThereKey = ({ notThere }: { notThere: string }) =>
	`not there: ${notThere}`;
const notThereText = ({ notThere }: { notThere: string }) =>
	`gbench.json names ${notThere}, which is not there: new cases get no tag`;

/** What each tags program was heard to do wrong, `""` for nothing, by its mark. */
const FAULTS_KEY = "tags_program_faults";
/** How many programs' faults are kept, the newest. */
const FAULTS_MOST = 20;

const faultsHeard = (records: Records): Record<string, string> =>
	JSON.parse(records.meta.get(FAULTS_KEY) || "{}");

/** TAG-1: a program's first fault, kept until its text changes and told in the Activity: once a text, never once a case. */
function faultHeard(records: Records, program: string, fault = ""): void {
	const heard = faultsHeard(records);
	if (heard[program] || heard[program] === fault) return;
	delete heard[program];
	records.meta.set(
		FAULTS_KEY,
		JSON.stringify(
			Object.fromEntries(
				[...Object.entries(heard), [program, fault]].slice(-FAULTS_MOST),
			),
		),
	);
	if (fault)
		records.activity.add({
			kind: "event",
			act: false,
			text: `case tags: ${fault}`,
		});
}

/** TAG-1: why the project's cases lack tags, its program as it is now, with that program's path; none while it tags them. */
export function tagsFaultOf(
	records: Records,
): { fault: string; program: string } | undefined {
	const program = tagsProgramNamed(records);
	if (!program) return undefined;
	if ("notThere" in program)
		return { fault: notThereText(program), program: program.notThere };
	const fault = faultsHeard(records)[program.mark];
	return fault ? { fault, program: program.named } : undefined;
}
