// A variant's tries as their answers (exp-reading#1249, #1250): the text joined, a JSON answer pretty and parsed,
// identical ones grouped, each try's asks, copied spans and grades beside it.
import { replyValueAt, structuredOf } from "../lib/reply-paths";
import { gradeLine, gradesOfTarget } from "../records";
import type { LabContext } from "./lab-context";
import {
	askedLines,
	copiedJson,
	copiedLines,
	copiedOfTry,
	windowsOfVariant,
} from "./lab-navigation";

/** One variant's tries as their answers: the text joined, a JSON answer pretty, identical ones grouped. */
export function answersOf(
	context: LabContext,
	variant: string,
	maxChars: number,
): {
	variant: string;
	variation: "identical" | { distinct: number };
	tries: {
		id: string;
		n: number;
		text: string;
		parsed: unknown;
		copied: { words: number; block: string }[];
		grades: { by: string; ok: boolean; why: string }[];
	}[];
	groups: { tries: number[]; departs?: { line: number; text: string } }[];
	notes: Record<number, { asked: string[]; copied: string[] }>;
} {
	const wholes: string[] = [];
	const held = context.records.tries.ofVariant(variant);
	const record = context.records.variants.get(variant);
	const windows = record ? windowsOfVariant(context, record) : new Map();
	const notes: Record<number, { asked: string[]; copied: string[] }> = {};
	// grades#1252: each try's grades, one line per grader, and in --json
	const grades = context.records.grades.list({ variant });
	const tries = held
		.filter((each) => each.kind === "try")
		.map((each) => {
			const spans = copiedOfTry(each, windows);
			const graded = gradesOfTarget(grades, "try", each.n);
			notes[each.n] = {
				asked: [
					...askedLines(held, each.n),
					...graded.map((grade) => `  ${gradeLine(grade)}`),
				],
				copied: copiedLines(spans),
			};
			const value = structuredOf(
				replyValueAt(
					{ response: each.response, usage: each.usage },
					"response.text",
				),
			);
			const whole =
				each.status !== "answered"
					? `failed: ${each.error ?? each.status}`
					: typeof value === "string"
						? value
						: JSON.stringify(value ?? null, null, 2);
			wholes.push(whole);
			const cut = whole.lastIndexOf("\n", maxChars);
			const text =
				whole.length <= maxChars
					? whole
					: `${whole.slice(0, cut > 0 ? cut : maxChars)}\n… ${whole.length - (cut > 0 ? cut : maxChars)} more chars: a higher --max`;
			// a structured answer parsed for graders; prose or a failure, null
			const parsed =
				each.status === "answered" && typeof value !== "string"
					? (value ?? null)
					: null;
			return {
				id: `v:${variant}/t:${each.n}`,
				n: each.n,
				text,
				parsed,
				copied: copiedJson(spans),
				grades: graded.map(({ by, ok, why }) => ({ by, ok, why })),
			};
		});
	const distinct = new Set(wholes).size;
	return {
		variant,
		variation: tries.length > 1 && distinct === 1 ? "identical" : { distinct },
		tries,
		groups: groupsOf(
			wholes,
			tries.map((each) => each.n),
		),
		notes,
	};
}

/** Identical answers grouped, the most common first; each other group with the first line where it departs from it. */
function groupsOf(
	wholes: string[],
	ns: number[],
): { tries: number[]; departs?: { line: number; text: string } }[] {
	const byText = new Map<string, number[]>();
	wholes.forEach((whole, i) => {
		byText.set(whole, [...(byText.get(whole) ?? []), ns[i] ?? i + 1]);
	});
	const ordered = [...byText].sort((a, b) => b[1].length - a[1].length);
	const common = (ordered[0]?.[0] ?? "").split("\n");
	return ordered.map(([whole, tries], i) => {
		if (i === 0) return { tries };
		const lines = whole.split("\n");
		const at = lines.findIndex((line, k) => line !== common[k]);
		const line = at === -1 ? lines.length : at;
		return {
			tries,
			departs: {
				line: line + 1,
				text: (lines[line] ?? "").trim().slice(0, 120),
			},
		};
	});
}
