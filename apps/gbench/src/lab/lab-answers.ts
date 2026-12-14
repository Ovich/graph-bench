// A variant's tries as their answers (exp-reading#1249, #1250): the text joined, a JSON answer pretty and parsed,
// identical ones grouped, each try's asks, copied spans and grades beside it.
import { replyValueAt, structuredOf } from "../lib/reply-paths";
import { gradeLine, gradesOfTarget } from "../records";
import { replyTextOf } from "./blind-answers";
import { answerTextsOf } from "./copied-spans";
import type { LabContext } from "./lab-context";
import {
	answerWordsOf,
	askedLines,
	copiedJson,
	copiedLines,
	copiedOfTry,
	inputOfVariant,
} from "./lab-navigation";

/** One variant's tries as their answers: the text joined, a JSON answer pretty, identical ones grouped. */
export function answersOf(
	context: LabContext,
	variant: string,
	maxChars: number,
	group?: RegExp,
): {
	variant: string;
	variation: "identical" | { distinct: number };
	tries: {
		id: string;
		n: number;
		text: string;
		parsed: unknown;
		failed: boolean;
		cost?: number;
		copied: { words: number; block: string }[];
		grades: { by: string; ok: boolean; why: string; check?: string }[];
	}[];
	groups: { tries: number[]; departs?: { line: number; text: string } }[];
	notes: Record<number, { asked: string[]; copied: string[] }>;
	grouped?: { value: string; count: number; tries: number[] }[];
} {
	const wholes: string[] = [];
	// what --group matches: the text alone, or the whole of an answer with none
	const groupable: string[] = [];
	const held = context.records.tries.ofVariant(variant);
	const record = context.records.variants.get(variant);
	const input = record
		? inputOfVariant(context, record)
		: { windows: new Map<string, string>(), texts: new Map<string, string>() };
	const windows = input.windows;
	const notes: Record<number, { asked: string[]; copied: string[] }> = {};
	// grades#1252: each try's grades, one line per grader, and in --json
	const grades = context.records.grades.list({ variant });
	const tries = held
		.filter((each) => each.kind === "try")
		.map((each) => {
			const spans = copiedOfTry(each, windows);
			const graded = gradesOfTarget(grades, "try", each.n);
			const value = structuredOf(
				replyValueAt(
					{ response: each.response, usage: each.usage },
					"response.text",
				),
			);
			const failed = each.status !== "answered";
			const words = failed ? 0 : answerWordsOf(value);
			notes[each.n] = {
				asked: [
					...askedLines(held, each.n),
					...graded.map((grade) => `  ${gradeLine(grade)}`),
				],
				copied: copiedLines(
					spans,
					words,
					input.texts,
					failed ? [] : answerTextsOf(value),
				),
			};
			const whole =
				each.status !== "answered"
					? `failed: ${each.error ?? each.status}`
					: replyTextOf(each);
			wholes.push(whole);
			groupable.push(
				typeof value === "string"
					? value
					: value == null
						? whole
						: JSON.stringify(value, null, 2),
			);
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
				failed,
				cost: each.cost,
				copied: copiedJson(spans),
				grades: graded.map(({ by, ok, why, check }) => ({
					by,
					ok,
					why,
					...(check ? { check } : {}),
				})),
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
		...(group
			? {
					grouped: groupedBy(
						tries.map((each, i) => ({
							n: each.n,
							whole: groupable[i] ?? "",
							failed: each.failed,
						})),
						group,
					),
				}
			: {}),
	};
}

/** Tries grouped by the regex's first capture over the whole answer (exp-reading-3#1253): most first, then by value;
 * no match or a group that did not take part is `(none)`, a failed try `(failed)`, both last and only when present. */
function groupedBy(
	tries: { n: number; whole: string; failed: boolean }[],
	pattern: RegExp,
): { value: string; count: number; tries: number[] }[] {
	const byValue = new Map<string, number[]>();
	for (const each of tries) {
		const match = each.failed ? null : pattern.exec(each.whole);
		const value = each.failed
			? "(failed)"
			: !match
				? "(none)"
				: match.length > 1
					? (match[1] ?? "(none)")
					: match[0];
		byValue.set(value, [...(byValue.get(value) ?? []), each.n]);
	}
	const last = (value: string) =>
		value === "(none)" ? 1 : value === "(failed)" ? 2 : 0;
	return [...byValue]
		.map(([value, ns]) => ({ value, count: ns.length, tries: ns }))
		.sort(
			(a, b) =>
				last(a.value) - last(b.value) ||
				b.count - a.count ||
				a.value.localeCompare(b.value),
		);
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
