// The cases of a draft as the person reads them on the start page: one row a recorded request, labelled from its lab's
// name, with a hint of its input (its size, its language when plain to see), when it was recorded, and a short preview.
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
	["French", ["le", "la", "les", "et", "des", "du", "pour", "avec", "est", "une"]],
	["German", ["der", "die", "das", "und", "mit", "für", "ist", "ein", "eine", "den"]],
	["Italian", ["il", "di", "che", "per", "con", "una", "gli", "della", "sono"]],
	["Spanish", ["el", "los", "las", "y", "con", "para", "una", "del", "por", "es"]],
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

/** The first lines that read as prose: headings, markup and data lines skipped, cut to a short preview. */
function previewOf(text: string): string {
	const prose = text
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(
			(line) =>
				line.length > 0 &&
				!/^(#|[[{<`|]|-{3,})/.test(line) &&
				/\p{L}{3,}/u.test(line),
		)
		.join(" ");
	const plain = prose || text.replace(/\s+/g, " ").trim();
	return plain.length > PREVIEW_LETTERS
		? `${plain.slice(0, PREVIEW_LETTERS).trimEnd()}…`
		: plain;
}

/** The longest start every name shares, cut back to a whole word: `wb-exp-` of `wb-exp-cook-e1` and `wb-exp-nurse-e1`. */
function sharedStart(names: string[]): string {
	if (names.length < 2) return "";
	let start = names[0] ?? "";
	for (const name of names) {
		while (!name.startsWith(start)) start = start.slice(0, -1);
	}
	const cut = Math.max(start.lastIndexOf("-"), start.lastIndexOf("_"));
	return cut >= 0 ? start.slice(0, cut + 1) : "";
}

/** A name a person reads: the start every case shares dropped, dashes and underscores as spaces. */
const labelOf = (name: string, shared: string): string =>
	name.slice(shared.length).replace(/[-_]+/g, " ").trim() || name;

/** One row a case: the tuning ones first, then the held-out ones; each group in the order its tag holds them. */
export function caseRowsOf(tuning: LabRecord[], held: LabRecord[]): CaseRow[] {
	const shared = sharedStart([...tuning, ...held].map(({ name }) => name));
	const rowOf = (lab: LabRecord, isHeld: boolean): CaseRow => {
		const texts = userTexts(lab.folder);
		const all = texts.join("\n");
		const language = languageOf(all);
		return {
			name: lab.name,
			label: labelOf(lab.name, shared),
			held: isHeld,
			words: (all.match(/\S+/g) ?? []).length,
			...(language ? { language } : {}),
			recorded: lab.created,
			preview: previewOf(texts.at(-1) ?? ""),
		};
	};
	return [
		...tuning.map((lab) => rowOf(lab, false)),
		...held.map((lab) => rowOf(lab, true)),
	];
}
