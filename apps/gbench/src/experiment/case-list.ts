// The cases of a draft as the person reads them on the start page: one row a recorded request, named by its lab's
// identifier, with a hint of its input (its size, its language when plain to see), when it was recorded, and a short preview.
// Generic: it reads the lab's own files, never what a project puts in them.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { CaseRow } from "@graph-bench/contracts";
import type { LabRecord } from "../records/labs-records";

const USER_FILE = /^messages\[(\d+)\]\.content\[(\d+)\]\.user\.md$/;
const PREVIEW_LETTERS = 320;

/** The words a language is plainly told by, its most common short words; a text names one only when it clearly leads. */
const LANGUAGES: [string, string[]][] = [
	["English", ["the", "and", "of", "to", "with", "for", "is", "in", "on"]],
	[
		"French",
		["le", "la", "les", "et", "des", "du", "pour", "avec", "est", "une"],
	],
	[
		"German",
		["der", "die", "das", "und", "mit", "für", "ist", "ein", "eine", "den"],
	],
	["Italian", ["il", "di", "che", "per", "con", "una", "gli", "della", "sono"]],
	[
		"Spanish",
		["el", "los", "las", "y", "con", "para", "una", "del", "por", "es"],
	],
];

function languageOf(text: string): string | undefined {
	const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
	if (words.length < 30) return undefined;
	const counts = LANGUAGES.map(([name, common]) => {
		const set = new Set(common);
		return [name, words.filter((word) => set.has(word)).length] as const;
	}).sort((a, b) => b[1] - a[1]);
	const [first, second] = counts;
	return first && first[1] >= 5 && first[1] >= 2 * (second?.[1] ?? 0)
		? first[0]
		: undefined;
}

/** The user messages of a lab, first to last, each its blocks' text joined. */
function userTexts(folder: string): string[] {
	let names: string[];
	try {
		names = readdirSync(folder);
	} catch {
		return [];
	}
	const byMessage = new Map<number, [number, string][]>();
	for (const name of names) {
		const found = USER_FILE.exec(name);
		if (!found) continue;
		const message = Number(found[1]);
		const block = Number(found[2]);
		let text = "";
		try {
			text = readFileSync(join(folder, name), "utf8");
		} catch {}
		byMessage.set(message, [...(byMessage.get(message) ?? []), [block, text]]);
	}
	return [...byMessage.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([, blocks]) =>
			blocks
				.sort((a, b) => a[0] - b[0])
				.map(([, text]) => text)
				.join("\n"),
		);
}

/** Its prose lines: headings, markup and data lines skipped. */
const proseLines = (text: string): string[] =>
	text
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(
			(line) =>
				line.length > 0 &&
				!/^(#|[[{<`|]|-{3,})/.test(line) &&
				/\p{L}{3,}/u.test(line),
		);

/**
 * What sets a case apart, cut short: its last user message's prose lines that most other cases do not share (the
 * prompt's own wording is shared), else its first prose lines. The one place a case's preview is made.
 */
function previewOf(text: string, shared: Set<string>): string {
	const lines = proseLines(text);
	const own = lines.filter((line) => !shared.has(line));
	const plain =
		(own.length ? own : lines).join(" ") || text.replace(/\s+/g, " ").trim();
	return plain.length > PREVIEW_LETTERS
		? `${plain.slice(0, PREVIEW_LETTERS).trimEnd()}…`
		: plain;
}

/** One row a case: the tuning ones first, then the test ones; each group in the order its tag holds them. */
export function caseRowsOf(
	tuning: LabRecord[],
	test: LabRecord[],
	originFor: (
		lab: LabRecord,
	) => Pick<CaseRow, "origin" | "originAddress" | "fromGraph">,
): CaseRow[] {
	const labs = [
		...tuning.map((lab) => ({ lab, isTest: false })),
		...test.map((lab) => ({ lab, isTest: true })),
	].map((each) => ({ ...each, texts: userTexts(each.lab.folder) }));
	// a line in more than half the cases is the prompt's, not the case's
	const counts = new Map<string, number>();
	for (const { texts } of labs)
		for (const line of new Set(proseLines(texts.at(-1) ?? "")))
			counts.set(line, (counts.get(line) ?? 0) + 1);
	const shared = new Set(
		[...counts]
			.filter(([, n]) => labs.length > 1 && n * 2 > labs.length)
			.map(([line]) => line),
	);
	return labs.map(({ lab, isTest, texts }) => {
		const all = texts.join("\n");
		const language = languageOf(all);
		return {
			name: lab.name,
			isTest,
			words: (all.match(/\S+/g) ?? []).length,
			...(language ? { language } : {}),
			recorded: lab.created,
			preview: previewOf(texts.at(-1) ?? "", shared),
			...originFor(lab),
		};
	});
}
