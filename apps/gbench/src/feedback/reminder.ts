// The line that reminds an agent of `gbench feedback`, at the two moments it has something to say: an experiment has just
// ended, or a command works after the same verb failed twice or more just before. At most once an hour a project.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { commandsJustBefore, verbOf } from "./just-before";

const AN_HOUR_MS = 60 * 60_000;
const FAILED_AT_LEAST = 2;
/** In the project's records folder: when it was last reminded. */
const REMINDED_FILE = "feedback-reminded";

/** An exit that says the command did not do what was typed: a run that stops to ask the person has. */
const WENT_WELL: readonly number[] = [
	EXIT.done,
	EXIT.stillRunning,
	EXIT.interrupted,
];

/** How many times `verb` failed in a row just before. */
function failuresBefore(recordsFolder: string, verb: string, now: number) {
	const before = commandsJustBefore(recordsFolder, now);
	const end = before.findIndex(
		(each) => verbOf(each.command) !== verb || WENT_WELL.includes(each.exit),
	);
	return end < 0 ? before.length : end;
}

/** The reminder this answer calls for, whenever the last one was. */
function reminderOf(
	{ kind }: VerbAnswer,
	verb: string,
	recordsFolder: string,
	now: number,
): string | undefined {
	// a help text
	if (kind === "help") return undefined;
	if (kind === "finish")
		return 'did gbench itself get in your way, or could it do better? gbench feedback "<what happened, what you did instead, what would be better>" --kind <bug|friction|idea>. Nothing to say: go on.';
	const failures = failuresBefore(recordsFolder, verb, now);
	return failures >= FAILED_AT_LEAST
		? `that took ${failures + 1} tries. What would have helped? gbench feedback "<…>" --kind friction. Nothing to say: go on.`
		: undefined;
}

function isDue(recordsFolder: string, now: number): boolean {
	const path = join(recordsFolder, REMINDED_FILE);
	if (!existsSync(path)) return true;
	return !(now - Date.parse(readFileSync(path, "utf8")) < AN_HOUR_MS);
}

/** The answer, with the reminder where it is due; an answer is never lost to one that can't be worked out. */
export function withReminder(
	answer: VerbAnswer,
	typed: readonly string[],
	recordsFolder: string,
	now = Date.now(),
): VerbAnswer {
	try {
		// a project with no records yet has no command kept, and no folder to say when in
		if (answer.exit !== EXIT.done || !existsSync(recordsFolder)) return answer;
		if (!isDue(recordsFolder, now)) return answer;
		const line = reminderOf(answer, typed[0] ?? "", recordsFolder, now);
		if (!line) return answer;
		writeFileSync(
			join(recordsFolder, REMINDED_FILE),
			new Date(now).toISOString(),
		);
		return { ...answer, next: [...answer.next, line] };
	} catch {
		return answer;
	}
}
