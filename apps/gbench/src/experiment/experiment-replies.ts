// A brief's replies, every round's tries at the mandate's read paths: the failed and differing first, at most
// BRIEF_TRIES, the count said whenever fewer are shown, and a variant's tries count beside its parent's (D18).
import { replyMissNote, replyValueAt } from "../lib/reply-paths";
import {
	type ExperimentRecord,
	gradeCountLines,
	gradeLine,
	gradesOfTarget,
	type TryRecord,
} from "../records";
import { BRIEF_REPLY_CHARS, BRIEF_TRIES } from "./consts";
import type { ExperimentContext } from "./experiment-rounds";
import { countedGradesOf } from "./round-grades";

const cut = (text: string): string =>
	text.length > BRIEF_REPLY_CHARS
		? `${text.slice(0, BRIEF_REPLY_CHARS)}… (cut at ${BRIEF_REPLY_CHARS} characters)`
		: text;

/** A variant's tries at the mandate's `read` paths, every round's: failed and differing first, at most `BRIEF_TRIES`,
 * and the count said whenever fewer are shown (D18). */
function replyLines(
	context: ExperimentContext,
	experiment: ExperimentRecord | undefined,
	variant: string,
	paths: string[],
): { lines: string[]; total: number } {
	const held = context.records.tries.ofVariant(variant);
	const tries = held.filter((each) => each.kind === "try");
	// exp-reading-2#1250: a try's asks, each answer's first line, under its reply
	const askedOf = (n: number) =>
		held
			.filter((each) => each.kind === "ask" && each.n === n)
			.map((ask) => {
				const text = replyValueAt(
					{ response: ask.response, usage: ask.usage },
					"response.text",
				);
				const first =
					typeof text === "string" ? (text.split("\n")[0] ?? "") : "";
				return `  v:${variant}/t:${n} asked why: ${cut(first)}`;
			});
	if (tries.length === 0) return { lines: ["  no reply yet"], total: 0 };
	// grades#1252: each try's grades under it, one count line per grader under the replies
	const grades = countedGradesOf(context, experiment, variant);
	const first = paths[0] ?? "response.text";
	const keyOf = (each: TryRecord) =>
		each.status === "answered"
			? JSON.stringify(
					replyValueAt({ response: each.response, usage: each.usage }, first) ??
						null,
				)
			: `failed ${each.n}`;
	const counts = new Map<string, number>();
	for (const each of tries)
		counts.set(keyOf(each), (counts.get(keyOf(each)) ?? 0) + 1);
	const common = Math.max(...counts.values());
	// fix-asks-in-groups: an asked try ranks with the differing ones, so the cut never hides its ask
	const asked = new Set(
		held.filter((each) => each.kind === "ask").map((each) => each.n),
	);
	const rank = (each: TryRecord) =>
		each.status !== "answered"
			? 0
			: counts.get(keyOf(each)) === common && !asked.has(each.n)
				? 2
				: 1;
	const shown = [...tries]
		.sort((a, b) => rank(a) - rank(b) || a.n - b.n)
		.slice(0, BRIEF_TRIES);
	const lines = shown.flatMap((each: TryRecord) => [
		...(each.status !== "answered"
			? [`  v:${variant}/t:${each.n}  failed: ${each.error ?? each.status}`]
			: paths.map((path) => {
					const reply = { response: each.response, usage: each.usage };
					const value = replyValueAt(reply, path);
					const text =
						typeof value === "string" ? value : JSON.stringify(value ?? null);
					const note = value == null ? replyMissNote(reply, path) : undefined;
					return `  v:${variant}/t:${each.n}  ${path}: ${cut(text)}${note ? ` (${note})` : ""}`;
				})),
		...askedOf(each.n),
		...gradesOfTarget(grades, "try", each.n).map(
			(grade) => `  v:${variant}/t:${each.n} ${gradeLine(grade)}`,
		),
	]);
	const counted = gradeCountLines(grades).map((line) => `  ${line}`);
	return {
		lines:
			shown.length < tries.length
				? [
						`  showing ${shown.length} of ${tries.length} tries (failed and differing first; all: gbench show v:${variant} --answers)`,
						...lines,
						...counted,
					]
				: [...lines, ...counted],
		total: tries.length,
	};
}

export /** The brief's replies, its parent's beside, both tries counts on one line so unequal sizes are seen (D18). */
function repliesBeside(
	context: ExperimentContext,
	experiment: ExperimentRecord | undefined,
	variant: string,
	parent: string | undefined,
	paths: string[],
): string[] {
	const own = replyLines(context, experiment, variant, paths);
	if (!parent) return ["its replies:", ...own.lines];
	const theirs = replyLines(context, experiment, parent, paths);
	return [
		`samples: v:${variant} ${own.total} · parent v:${parent} ${theirs.total}`,
		"its replies:",
		...own.lines,
		`its parent's, v:${parent}:`,
		...theirs.lines,
	];
}
