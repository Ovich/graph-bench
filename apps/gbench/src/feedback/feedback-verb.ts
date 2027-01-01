// `gbench feedback`: a note about the bench itself, kept on this machine; its list, its text ready for a public issue, its
// close. Answered by the CLI's own process, so it works with the bench stopped or broken, and starts none.
import { homedir } from "node:os";
import { basename, join } from "node:path";
import {
	EXIT,
	FEEDBACK_KINDS,
	type FeedbackKind,
	type FeedbackNote,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { refusalAnswer } from "../lib/cli-output";
import { readGivenText, UnreadableGivenFile } from "../lib/given-text";
import { localTimeText } from "../lib/local-time";
import { plural } from "../lib/plural";
import { VERB_NAMES } from "../lib/verb-table";
import { GBENCH_VERSION } from "../lib/version";
import { ProjectReading } from "../project/reading";
import { Records } from "../records";
import { commandsJustBefore, verbOf } from "./just-before";
import {
	type CleanedText,
	cleaned,
	leftWords,
	type PrivateName,
} from "./left-out";
import { addNote, closeNote } from "./notes-log";
import { FeedbackReading } from "./reading";

interface Asked {
	folder: string;
	address: string;
	args: string[];
	flags: Record<string, string | boolean>;
}

/** What this command refuses, and the line that says its form. */
class Refused extends Error {
	constructor(
		why: string,
		readonly next = ["gbench feedback --help"],
	) {
		super(why);
	}
}

/** One thing a note; a log pasted whole is none. */
const CHARS_MOST = 4_000;
/** GitHub refuses an address much longer. */
const LINK_CHARS_MOST = 7_000;
const ISSUES = "https://github.com/Ovich/graph-bench/issues/new";
const OS_NAMES: Partial<Record<NodeJS.Platform, string>> = {
	win32: "Windows",
	darwin: "macOS",
	linux: "Linux",
};

const ACTS = { list, report, close } as const;
/** A note may begin with one of these words: it is the act alone, or before a number. */
function actOf([first = "", number]: string[]) {
	if (!Object.hasOwn(ACTS, first)) return undefined;
	const isAct =
		number === undefined || (first !== "list" && /^#?\d+$/.test(number));
	return isAct ? ACTS[first as keyof typeof ACTS] : undefined;
}

export async function feedbackAnswer(asked: Asked): Promise<VerbAnswer> {
	try {
		const act = actOf(asked.args) ?? note;
		const { text, data, next = [] } = await act(asked);
		return {
			kind: "feedback",
			address: asked.address,
			text,
			data,
			truncated: false,
			next,
			exit: EXIT.done,
		};
	} catch (error) {
		if (!(error instanceof Refused || error instanceof UnreadableGivenFile))
			throw error;
		return refusalAnswer(
			"feedback",
			asked.address,
			error.message,
			error instanceof Refused ? error.next : ["gbench feedback --help"],
		);
	}
}

interface Said {
	text: string;
	data: unknown;
	next?: string[];
}

async function note(asked: Asked): Promise<Said> {
	const { kind = "friction" } = asked.flags;
	if (!FEEDBACK_KINDS.includes(kind as FeedbackKind))
		throw new Refused(`--kind is one of ${FEEDBACK_KINDS.join(", ")}`);
	const given = await textGiven(asked, asked.args);
	if (!/\s/.test(given))
		throw new Refused(
			"a note says what happened, what you did instead, what would be better",
		);
	const { unread, ...kept } = cleanedFor(asked.folder, given);
	const verb = verbOfNote(kept.text, asked.folder);
	const noted = addNote({
		at: new Date().toISOString(),
		kind: kind as FeedbackKind,
		...(verb && { verb }),
		version: GBENCH_VERSION,
		os: OS_NAMES[process.platform] ?? process.platform,
		...kept,
	});
	return {
		text: [
			`noted, #${noted.n}, kept on this computer, nothing sent:`,
			...indented(noted.text),
			...leftLines(noted),
			...unread,
		].join("\n"),
		data: { noted },
	};
}

async function list(): Promise<Said> {
	const notes = FeedbackReading.notes();
	const open = notes.filter((each) => !each.closed);
	const closed = notes.filter((each) => each.closed);
	return {
		text: [
			notes.length
				? `${plural(open.length, "open note")} on gbench itself, ${closed.length} closed`
				: "no note on gbench itself yet",
			...[...open, ...closed].flatMap((each) => [
				`#${each.n} ${[each.kind, each.verb && `gbench ${each.verb}`, each.version, localTimeText(each.at)].filter(Boolean).join(" · ")}`,
				...indented(each.text),
				...(each.closed ? [`  closed: ${each.closed.why}`] : []),
			]),
		].join("\n"),
		data: { notes },
		next: open.length
			? [
					'a note goes on with gbench feedback report <n>, a public issue for the person to send or not, or ends with gbench feedback close <n> "<why>"',
				]
			: [],
	};
}

async function report(asked: Asked): Promise<Said> {
	const noted = openNote(asked.args[1]);
	const instead = asked.args.slice(2);
	const isRewritten =
		instead.length > 0 || asked.flags["note-file"] !== undefined;
	const { unread, ...said } = isRewritten
		? cleanedFor(asked.folder, await textGiven(asked, instead))
		: { text: noted.text, left: {}, unread: [] };
	const again = `gbench feedback report ${noted.n} "<text>"`;
	const link = issueLinkOf(noted, said.text);
	if (link.length > LINK_CHARS_MOST)
		throw new Refused(
			`#${noted.n} is too long for a link: write it shorter: ${again}`,
		);
	return {
		text: [
			said.text,
			madeBy(noted),
			...leftLines(said),
			...unread,
			`nothing sent. The issue will be public: read it for anything private still there, and write it again without it: ${again}`,
		].join("\n"),
		data: { n: noted.n, ...said, link },
		next: [
			`ask: show the person this text and link, they send it themselves or not: ${link}`,
			`fill: gbench feedback close ${noted.n} "<reported, or not reported>"`,
		],
	};
}

async function close(asked: Asked): Promise<Said> {
	const { n } = openNote(asked.args[1]);
	const given = asked.args.slice(2).join(" ").trim();
	if (!given)
		throw new Refused("close says why, in a few words", [
			`gbench feedback close ${n} "<why>"`,
		]);
	const { text: why, unread } = cleanedFor(asked.folder, given);
	closeNote(n, why);
	return {
		text: [`#${n} closed: ${why}`, ...unread].join("\n"),
		data: { closed: n, why },
	};
}

function openNote(typed: string | undefined): FeedbackNote {
	const n = Number(typed?.replace("#", ""));
	const noted = FeedbackReading.notes().find((each) => each.n === n);
	const listed = ["gbench feedback list"];
	if (typed === undefined) throw new Refused("which note? its number", listed);
	if (!noted) throw new Refused(`no note #${n}`, listed);
	if (noted.closed)
		throw new Refused(`#${n} is closed already: ${noted.closed.why}`, listed);
	return noted;
}

/** The words typed, several where a shell dropped the quotes inside them, or those of `--note-file`. */
async function textGiven(asked: Asked, words: string[]): Promise<string> {
	const file = asked.flags["note-file"];
	if (typeof file === "string" && words.length)
		throw new Refused("a text or --note-file, not both");
	const text = (
		typeof file === "string" ? await readGivenText(file) : words.join(" ")
	).trim();
	if (!text) throw new Refused("nothing to note: it is empty");
	if (text.length > CHARS_MOST)
		throw new Refused(
			`${text.length} characters: a note holds ${CHARS_MOST} at most, one thing each`,
		);
	// however this shell runs it, one name for a command
	return text.replace(
		/\bnpx (?:-y |--yes )?graph-bench(?:@[\w.-]+)?(?= )/g,
		"gbench",
	);
}

/** The text without what is private to the person or the project `folder` is of; `unread`, a line where its names could not be read. */
function cleanedFor(
	folder: string,
	text: string,
): CleanedText & { unread: string[] } {
	// a repository of several servers: each is a project of its own
	const projects = [
		folder,
		...ProjectReading.several(folder).map((server) => join(folder, server)),
	];
	const names: PrivateName[] = projects.flatMap((each) =>
		[Records.displayName(each), basename(each)].map((name) => ({
			of: "project" as const,
			name,
		})),
	);
	const unread: string[] = [];
	try {
		for (const each of projects)
			names.push(
				...(Records.readFor(each, {}, (records) => records.namesHeld()) ?? []),
			);
	} catch {
		unread.push(
			"this project's records can't be read now: names of its graphs, steps and cases may still be there",
		);
	}
	return {
		...cleaned(text, {
			names,
			folders: [homedir(), ...projects, process.cwd()],
		}),
		unread,
	};
}

/** The verb a note is about: the one it names as a command, or begins with; else the command typed last. */
function verbOfNote(text: string, folder: string): string | undefined {
	const known = (word: string | undefined) =>
		VERB_NAMES.find((verb) => verb === word);
	return (
		known(
			[...text.matchAll(/\bgbench(?:-dev)? ([a-z]+)/g)]
				.map(([, word]) => word)
				.find(known),
		) ??
		known(/^[a-z]+/i.exec(text)?.[0]?.toLowerCase()) ??
		known(
			verbOf(
				commandsJustBefore(Records.recordsFolderOf(folder))[0]?.command ?? "",
			),
		)
	);
}

const madeBy = ({ version, os }: FeedbackNote) =>
	`graph-bench ${version}, ${os}`;

function issueLinkOf(noted: FeedbackNote, text: string): string {
	const [first = ""] = text.split("\n");
	const title = first.length > 80 ? `${first.slice(0, 79).trimEnd()}…` : first;
	return `${ISSUES}?${new URLSearchParams({
		title: `${noted.kind}: ${title}`,
		body: `${text}\n\n${madeBy(noted)}`,
	})}`;
}

const indented = (text: string) => text.split("\n").map((line) => `  ${line}`);

const leftLines = ({ left }: Pick<CleanedText, "left">): string[] =>
	Object.keys(left).length ? [`left out: ${leftWords(left)}`] : [];
