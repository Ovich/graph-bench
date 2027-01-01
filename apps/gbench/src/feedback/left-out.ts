// What a note about the bench never keeps: what is private to a person or their project goes out before anything is
// written, a word in its place (`<a path>`). Two sorts: what has a form of its own (an address, a key, a path), and the
// names the project's records hold.
import {
	FEEDBACK_KINDS,
	LEFT_OUT,
	LEFT_OUT_MARK,
	type LeftOutKind,
} from "@graph-bench/contracts";
import { FLAG_NAMES, VERB_NAMES } from "../lib/verb-table";

export interface PrivateName {
	of: LeftOutKind;
	name: string;
}

export interface CleanedText {
	text: string;
	left: Partial<Record<LeftOutKind, number>>;
}

const mark = (kind: LeftOutKind) => `<${LEFT_OUT[kind]}>`;
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** A word of an address or a path, up to a space, a quote or a bracket; the sentence's own full stop is not its. */
const REST = String.raw`[^\s"'\`<>|,;()]*[^\s"'\`<>|,;().:!?]`;
/** A folder whose name holds spaces, told by the backslash after it; a file's name ends before one. */
const SPACED_FOLDERS = String.raw`(?:(?:(?!\.\w{1,5}\s)[^\\/:*?"<>|\r\n,;])+\\)*`;

/** In this order: an address holds a path, a path may hold a key. Each with the words of its match that stay, if any. */
const FORMS: readonly { of: LeftOutKind; form: RegExp; stays?: string }[] = [
	{
		of: "address",
		form: new RegExp(String.raw`\b[a-z][a-z0-9+.-]*:\/\/${REST}`, "gi"),
	},
	// git@host:owner/repository.git
	{ of: "address", form: /\b[\w.-]+@[\w.-]+:[\w./~-]*\w/g },
	{ of: "email", form: /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi },
	{
		of: "address",
		form: /(?<![\w@./\\-])(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|ai|app|cloud|co|ch|eu|uk|de|fr)\b(?::\d+)?(?:\/[^\s"'`<>,;()]*)?/gi,
	},
	{
		of: "address",
		form: /(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?![\w.]*\w)/g,
	},
	{ of: "key", form: /-----BEGIN[\s\S]+?(?:-----END[^-]*-----|$)/g },
	{ of: "key", form: /(\bBearer\s+)[^\s"'`<>,;]+/gi, stays: "$1" },
	// PASSWORD=…, "password": "…", api_key=…, and token: … where it holds a digit
	{
		of: "key",
		form: /((?:password|passwd|pwd|secret)["']?\s*[:=]\s*["']?|(?:key|token)["']?\s*(?:=\s*["']?|:\s*["']?(?=[^\s"'`<>,;]*\d)))[^\s"'`<>,;]+/gi,
		stays: "$1",
	},
	{
		of: "key",
		form: /\b(?:sk|pk|rk|gh[a-z]|github_pat|glpat|xox[a-z]|hf|lsv2|npm)[-_](?=[\w-]*\d)[\w-]{10,}/g,
	},
	{
		of: "key",
		form: /\b(?:AKIA[A-Z0-9]{12,}|AIza[\w-]{20,}|eyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?)/g,
	},
	// a thread's or a run's id
	{
		of: "run",
		form: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
	},
	// <graph>/<run>, whatever the graph's name; `v1/r12` and `original/r3` are the bench's own
	{
		of: "run",
		form: /(?<![\w/.:-])(?!(?:v\d+|original)\/)[\w.-]+\/(?:r\d+|@last|thread:[\w-]+)(?:\/\d{4}(?::[\w[\].]+)?)?(?![\w/])/g,
	},
	// a long run of letters and digits mixed, before the paths: a key may hold a slash; one that goes on to an extension is a path
	{
		of: "key",
		form: /(?<![\w/\\.+-])(?=[\w/+-]*\d)(?=[\w/+-]*[a-z])(?=[\w/+-]*[A-Z])(?![\w/+-]*[.\\]\w)[\w/+-]{32,}={0,2}/g,
	},
	// between quotes, whatever it holds
	{
		of: "path",
		form: /(["'`])(?:[a-z]:[\\/]|\\\\|~[\\/]|\/[\w.])(?:(?!\1)[^\r\n])*(?=\1)/gi,
		stays: "$1",
	},
	{
		of: "path",
		form: new RegExp(
			String.raw`(?<!\w)[a-z]:[\\/]${SPACED_FOLDERS}${REST}`,
			"gi",
		),
	},
	{ of: "path", form: new RegExp(String.raw`(?<!\S)\\\\${REST}`, "g") },
	{
		of: "path",
		form: new RegExp(
			String.raw`(?:(?<!\w)~|\$(?:env:)?\w+|%\w+%)[\\/]${REST}`,
			"gi",
		),
	},
	{
		of: "path",
		form: new RegExp(
			String.raw`(?<![\w/.:<>)\]~-])\/(?=[A-Za-z_.@])${REST}`,
			"g",
		),
	},
	{
		of: "path",
		form: new RegExp(String.raw`(?<![\w/.-])\.{1,2}[\\/]${REST}`, "g"),
	},
	// relative: folders, then a file with its extension
	{
		of: "path",
		form: /(?<![\w/\\.-])(?:[\w@.-]+[\\/])+[\w@.-]*\.[a-z]{1,6}\b(?::\d+)*/gi,
	},
	{ of: "path", form: /(?<![\w/\\.-])(?:[\w@.-]+\\)+[\w@.-]*[\w@-]/g },
	// any other long run of letters and digits mixed
	{
		of: "key",
		form: /(?<![A-Za-z0-9])(?=[A-Za-z]*\d)(?=\d*[A-Za-z])[A-Za-z0-9]{20,}/g,
	},
];

/**
 * The bench's own words, which a name that is one of them never takes out of a note: every verb, flag and kind, and what
 * the bench speaks of. So a graph named `run` or a case named `show` stays readable in a note, and gives nothing away: it
 * is a word of ours. Its address (`run/r41`) goes, as every address does; any other name goes wherever it stands.
 */
const OWN_WORDS = new Set([
	...VERB_NAMES,
	...FLAG_NAMES,
	...FEEDBACK_KINDS,
	..."agent answer bench call capture check checkout commit comparison criterion gbench graph graph-bench goal hint hook hub input instance judge langgraph model next output page panel person project prompt question record replay report run server state step store thread tool verdict version worktree"
		.split(" ")
		.flatMap((word) => [word, `${word}s`]),
]);

/** What is read past as it stands: a command of ours, a flag of ours, what was already left out. */
const OURS = [
	String.raw`gbench(?:-dev)? (?:${VERB_NAMES.join("|")})(?![\w-])`,
	String.raw`--(?:${FLAG_NAMES.join("|")})(?![\w-])`,
	LEFT_OUT_MARK.source.replace("(", "(?:"),
].join("|");

/** `refund_triage`, `refund-triage` and `refund triage` are one name. */
const partsOf = (name: string) => name.split(/[-_\s]+/).filter(Boolean);
const sameName = (name: string) => partsOf(name).join("-").toLowerCase();

function withoutNames(text: string, names: readonly PrivateName[]): string {
	const kinds = new Map<string, LeftOutKind>();
	for (const { of, name } of names) {
		const key = sameName(name);
		const isTelling = key.length > 1 && !/^\d+$/.test(key);
		if (isTelling && !OWN_WORDS.has(key) && !kinds.has(key)) kinds.set(key, of);
	}
	if (!kinds.size) return text;
	const forms = [...kinds.keys()]
		// the whole of a name before one that begins it
		.sort((one, other) => other.length - one.length)
		.map((key) => key.split("-").map(literal).join(String.raw`[-_\s]?`));
	const found = new RegExp(
		`${OURS}|(?<![\\p{L}\\p{N}])(${forms.join("|")})(?![\\p{L}\\p{N}])`,
		"giu",
	);
	// written without its separators (`refundtriage`), it is found by its letters alone
	const byLetters = new Map(
		[...kinds].map(([key, of]) => [key.replaceAll("-", ""), of]),
	);
	return text.replace(found, (whole, name?: string) => {
		const of = name && byLetters.get(name.toLowerCase().replace(/[-_\s]/g, ""));
		return of ? mark(of) : whole;
	});
}

/** The text with what is private out of it, and how much of each was. `folders`: where the person works, whatever their names hold. */
export function cleaned(
	text: string,
	{
		names,
		folders,
	}: { names: readonly PrivateName[]; folders: readonly string[] },
): CleanedText {
	// a drive's root holds everything
	const known = folders.filter((folder) => folder.length > 3);
	const inFolders = known.length
		? new RegExp(
				`(?:${known
					.toSorted((one, other) => other.length - one.length)
					.map((folder) =>
						folder.split(/[\\/]/).map(literal).join(String.raw`[\\/]`),
					)
					.join("|")})(?:[\\\\/]${REST})?(?![\\w-])`,
				"gi",
			)
		: undefined;
	const withoutFolders = inFolders
		? text.replace(inFolders, mark("path"))
		: text;
	const withoutForms = FORMS.reduce(
		(held, { of, form, stays = "" }) =>
			held.replace(form, `${stays}${mark(of)}`),
		withoutFolders,
	);
	const kept = withoutNames(withoutForms, names);
	return { text: kept, left: leftIn(kept) };
}

const KIND_OF = new Map(
	Object.entries(LEFT_OUT).map(([kind, words]) => [words, kind as LeftOutKind]),
);

/** Counted in the order they stand in. */
function leftIn(text: string): CleanedText["left"] {
	const left: CleanedText["left"] = {};
	for (const [, words = ""] of text.matchAll(LEFT_OUT_MARK)) {
		const kind = KIND_OF.get(words as never);
		if (kind) left[kind] = (left[kind] ?? 0) + 1;
	}
	return left;
}

/** `1 run, 2 addresses, the project`. */
export const leftWords = (left: CleanedText["left"]): string =>
	Object.entries(left)
		.map(([kind, count]) =>
			kind === "project"
				? LEFT_OUT.project
				: `${count} ${kind}${count === 1 ? "" : kind.endsWith("s") ? "es" : "s"}`,
		)
		.join(", ");
