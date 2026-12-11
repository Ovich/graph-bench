// `gbench show`'s lab forms (call-labs#D15, #D22): a lab, a variant, a try, an ask; `--diff` against the parent;
// `--read` the mask over a variant's replies, `--varies`, `--count`; every read recorded (PD22).
import {
	EXIT,
	type LabFileChange,
	matchWordsOf,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { ChatUsage } from "@graph-bench/langgraph";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { replyMissNote, replyValueAt, structuredOf } from "../lib/reply-paths";
import { answerOf, refused } from "../lib/verb-answers";
import {
	gradeCountLines,
	gradeLine,
	gradesOfTarget,
	type LabRecord,
	type TryRecord,
	type VariantRecord,
} from "../records";
import { NEW_LAB_NO_FREE_TRIES } from "./consts";
import { unifiedDiff } from "./file-diff";
import {
	type LabAddress,
	labAddressOf,
	tryAddress,
	variantAddress,
} from "./lab-addresses";
import type { LabContext } from "./lab-context";
import { fileChangesOf, type WrittenBody } from "./lab-files";
import { readBody, readFiles, readIndex } from "./lab-folder";
import {
	askedLines,
	childLines,
	childrenOf,
	copiedJson,
	copiedLines,
	copiedOfTry,
	windowsOfVariant,
} from "./lab-navigation";
import { resendNextLines } from "./lab-next-lines";
import { filesLines, fillHint } from "./lab-opening";
import { latestMatchOf } from "./lab-reads";
import { answerText, firstLineOf } from "./lab-sending";
import { misnamedLines } from "./misnamed-labs";

export interface LabShowOptions {
	diff?: boolean;
	read?: string;
	varies?: boolean;
	count?: string;
	/** `--answers [--with v:<other>] [--max <tokens>]`: each try's answer, whole (exp-reading#1249). */
	answers?: boolean;
	with?: string;
	maxTokens?: number;
}

const labLink = (context: LabContext, about: string) =>
	`gbench://${context.records.project.name}/${about}`;

function shown(
	context: LabContext,
	about: string,
	text: string,
	next: string[],
	data: unknown,
): VerbAnswer {
	const address = labLink(context, about);
	return {
		...answerOf(
			context,
			"lab",
			`${text}\naddress: ${address}`,
			next,
			EXIT.done,
			data,
		),
		address,
	};
}

const costOf = (tries: TryRecord[]): number =>
	tries.reduce((sum, each) => sum + (each.cost ?? 0), 0);

function sourceText(lab: LabRecord): string {
	switch (lab.source.from) {
		case "call":
			return `${lab.source.address} (${lab.source.node})`;
		case "variant":
			return `v:${lab.source.variant}`;
		case "new":
			return "written new";
	}
}

/** The lab's spend, all its tries (experiments#D35 (12)); the budget is an experiment's. */
function budgetText(lab: LabRecord): string {
	return `spent ${moneyText(lab.spent)} on the lab${lab.source.from === "new" ? ` (${NEW_LAB_NO_FREE_TRIES})` : ""}`;
}

const changesText = (changes: LabFileChange[]): string =>
	changes.length
		? changes.map((change) => `${change.file} (${change.change})`).join(", ")
		: "unchanged";

function labShown(context: LabContext, lab: LabRecord): VerbAnswer {
	const index = readIndex(lab.folder);
	const recorded = readBody(lab.folder, null) as WrittenBody;
	const match = latestMatchOf(context, lab.name);
	const variants = context.records.variants.ofLab(lab.name);
	const hint = fillHint(readFiles(lab.folder, index).files);
	const lines = [
		`lab:${lab.name}  from ${sourceText(lab)}`,
		`match: ${match ? matchWordsOf(match) : "not sent yet"}`,
		budgetText(lab),
		...(lab.error ? [`the call failed: ${lab.error}`] : []),
		...(index.note ? [index.note] : []),
		`folder: ${lab.folder}`,
		"files:",
		...filesLines(lab.folder, recorded),
		...(hint ? [hint] : []),
		variants.length ? "variants:" : "no variant yet",
		...variants.map((variant) => {
			const tries = context.records.tries.ofVariant(variant.name);
			return `  ${variantAddress(variant.name)}${originWordsOf(variant, lab)}  ${changesText(variant.changes)}  ${tries.length} tries  ${moneyText(costOf(tries))}${variant.match ? `  ${matchWordsOf(variant.match)}` : ""}`;
		}),
	];
	const last = variants.at(-1);
	return shown(
		context,
		`lab:${lab.name}`,
		lines.join("\n"),
		last
			? [
					gbenchLine("show", `v:${last.name}`),
					gbenchLine("show", `lab:${lab.name}`, "--diff"),
				]
			: resendNextLines(context, lab.name).next,
		{
			lab,
			variants,
			match,
			...(index.note ? { note: index.note } : {}),
			...(index.capture ? { capture: index.capture } : {}),
		},
	);
}

function tryLine(each: TryRecord, k: number): string {
	const address =
		each.kind === "ask"
			? `${tryAddress(each.variant, each.n)}/ask:${k}`
			: tryAddress(each.variant, each.n);
	if (each.status === "sending") return `  ${address}  still answering`;
	if (each.status === "failed")
		return `  ${address}  failed  ${each.error ?? ""}  no cost`;
	const took =
		each.endedMs && each.sentMs
			? `  ${((each.endedMs - each.sentMs) / 1000).toFixed(1)} s`
			: "";
	return `  ${address}  answered  ${each.cost === undefined ? "cost —" : moneyText(each.cost)}${took}  ${each.kind === "ask" ? `asked: ${each.question ?? ""}  → ${firstLineOf(each.response)}` : firstLineOf(each.response)}`;
}

/** Where a variant comes from: its parent, the failed call it was opened from (call-labs#D14), or the baseline. */
export function originWordsOf(
	variant: VariantRecord,
	lab: LabRecord | undefined,
): string {
	if (variant.parent) return `  from ${variant.parent}`;
	return lab?.error ? "  from the failed call" : "  baseline";
}

function variantShown(context: LabContext, variant: VariantRecord): VerbAnswer {
	const tries = context.records.tries.ofVariant(variant.name);
	const rounds = [...new Set(tries.map((each) => each.round))];
	const lines = [
		`${variantAddress(variant.name)}  lab:${variant.lab}${originWordsOf(variant, context.records.labs.get(variant.lab))}`,
		...(variant.why ? [`why: ${variant.why}`] : []),
		`changes: ${changesText(variant.changes)}`,
		...(variant.match ? [`match: ${matchWordsOf(variant.match)}`] : []),
		...rounds.flatMap((round) => [
			`round ${round}:`,
			...tries
				.filter((each) => each.round === round)
				.map((each) =>
					tryLine(
						each,
						tries.filter(
							(other) =>
								other.kind === "ask" &&
								other.n === each.n &&
								other.round <= each.round,
						).length,
					),
				),
		]),
	];
	const children = childrenOf(context, variant.name);
	lines.push(...childLines(children));
	const firstTry = tries.find((each) => each.kind === "try");
	return shown(
		context,
		variantAddress(variant.name),
		lines.join("\n"),
		firstTry
			? [
					...(children.length === 1
						? [gbenchLine("show", `v:${children[0]}`, "--brief")]
						: []),
					gbenchLine("show", tryAddress(variant.name, firstTry.n)),
					gbenchLine(
						"show",
						`v:${variant.name}`,
						"--read",
						"response.content[0].text",
						"--varies",
					),
				]
			: resendNextLines(context, `v:${variant.name}`).next,
		{ variant, tries },
	);
}

function tryShown(
	context: LabContext,
	address: Extract<LabAddress, { kind: "try" | "ask" }>,
): VerbAnswer | undefined {
	const tries = context.records.tries.ofVariant(address.variant);
	const held =
		address.kind === "try"
			? tries.find((each) => each.kind === "try" && each.n === address.n)
			: tries.filter((each) => each.kind === "ask" && each.n === address.n)[
					address.k - 1
				];
	if (!held) return undefined;
	const usage = ChatUsage.ofProvider(held.usage);
	const about =
		address.kind === "try"
			? tryAddress(address.variant, address.n)
			: `${tryAddress(address.variant, address.n)}/ask:${address.k}`;
	const lines = [
		`${about}  ${held.status}${held.cost === undefined ? "" : `  ${moneyText(held.cost)}`}`,
		...(held.question ? [`asked: ${held.question}`] : []),
		...(usage.reported === "whole"
			? [
					`usage: input ${usage.input} (read ${usage.read}, written ${usage.written}, plain ${usage.plain}), output ${usage.output}`,
				]
			: []),
		...(held.sentMs && held.endedMs
			? [
					`timing: first content ${held.firstContentMs ? `${((held.firstContentMs - held.sentMs) / 1000).toFixed(1)} s` : "—"}, ended ${((held.endedMs - held.sentMs) / 1000).toFixed(1)} s`,
				]
			: []),
		...(held.error ? [`error: ${held.error}`] : []),
		"reply:",
		answerText(held.response) || "—",
	];
	return shown(
		context,
		about,
		lines.join("\n"),
		[
			gbenchLine(
				"resend",
				tryAddress(address.variant, address.n),
				"--ask",
				"why did you answer this way?",
			),
		],
		{ try: held },
	);
}

/** `--diff`: a variant against its parent, or a lab's folder against the variant it started from. */
/** Each changed file's line and its unified diff. */
function diffLinesOf(
	before: WrittenBody["files"],
	after: WrittenBody["files"],
): string[] {
	return fileChangesOf(before, after).flatMap((change) => [
		`${change.file}: ${change.change}`,
		...(change.change === "line endings only"
			? []
			: unifiedDiff(
					change.file,
					before[change.file] ?? "",
					after[change.file] ?? "",
				)),
	]);
}

function diffShown(
	context: LabContext,
	about: string,
	before: WrittenBody["files"],
	after: WrittenBody["files"],
	ignored: string[],
): VerbAnswer {
	const changes = fileChangesOf(before, after);
	const lines = diffLinesOf(before, after);
	return shown(
		context,
		about,
		[
			...(lines.length ? lines : ["no change against the parent"]),
			...(ignored.length ? [`ignored: ${ignored.join(", ")}`] : []),
		].join("\n"),
		resendNextLines(context, about.replace(/^lab:/, "")).next,
		{ changes },
	);
}

function labDiff(context: LabContext, lab: LabRecord): VerbAnswer {
	const index = readIndex(lab.folder);
	const parent = readBody(lab.folder, index.base);
	const { files, ignored } = readFiles(lab.folder, index);
	return diffShown(
		context,
		`lab:${lab.name}`,
		parent?.files ?? {},
		files,
		ignored,
	);
}

function variantDiff(context: LabContext, variant: VariantRecord): VerbAnswer {
	const { before, after } = variantFilesOf(context, variant);
	return diffShown(context, variantAddress(variant.name), before, after, []);
}

/** A variant's files and its parent's (the lab's recorded body for a baseline). */
function variantFilesOf(
	context: LabContext,
	variant: VariantRecord,
): { before: WrittenBody["files"]; after: WrittenBody["files"] } {
	const lab = context.records.labs.get(variant.lab);
	const own = lab ? readBody(lab.folder, variant.name) : undefined;
	const parentVariant = variant.parent
		? context.records.variants.get(variant.parent)
		: undefined;
	const parentLab = parentVariant
		? context.records.labs.get(parentVariant.lab)
		: lab;
	const parent = parentLab
		? readBody(parentLab.folder, parentVariant ? parentVariant.name : null)
		: undefined;
	return {
		before: parent?.files ?? own?.files ?? {},
		after: own?.files ?? {},
	};
}

/** `--read <path,…>` over a variant's tries (call-labs#D22): `response.content[0].text`, `usage.output_tokens`. */
function readShown(
	context: LabContext,
	variant: VariantRecord,
	options: LabShowOptions,
): VerbAnswer {
	const tries = context.records.tries
		.ofVariant(variant.name)
		.filter((each) => each.kind === "try" && each.status === "answered");
	const typedPaths = (options.read ?? "").split(",").filter(Boolean);
	const paths = typedPaths.length ? typedPaths : ["response.content[0].text"];
	context.records.reads.add(variant.name, paths);
	const valuesOf = (path: string) =>
		tries.map((each) =>
			replyValueAt({ response: each.response, usage: each.usage }, path),
		);
	const shownPaths = options.varies
		? paths.filter((path) => {
				const values = valuesOf(path).map((value) => JSON.stringify(value));
				return new Set(values).size > 1;
			})
		: paths;
	const counter = options.count ? safeRegex(options.count) : undefined;
	const lines =
		shownPaths.length === 0 && options.varies
			? ["no path varies between the tries"]
			: tries.flatMap((each) => [
					`${tryAddress(each.variant, each.n)}:`,
					...shownPaths.map((path) => {
						const reply = { response: each.response, usage: each.usage };
						const value = replyValueAt(reply, path);
						const text =
							typeof value === "string" ? value : JSON.stringify(value);
						const count = counter
							? `  (${(text ?? "").match(counter)?.length ?? 0} matches of /${options.count}/)`
							: "";
						const note = value == null ? replyMissNote(reply, path) : undefined;
						return `  ${path}${count}: ${text ?? "not in the reply"}${note ? ` (${note})` : ""}`;
					}),
				]);
	return shown(
		context,
		variantAddress(variant.name),
		[
			`${variantAddress(variant.name)}  ${tries.length} answered tries`,
			...lines,
		].join("\n"),
		[gbenchLine("show", `v:${variant.name}`)],
		{ paths: shownPaths, tries: tries.length },
	);
}

/** One variant's tries as their answers: the text joined, a JSON answer pretty, identical ones grouped. */
function answersOf(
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

/** `show v:<variant> --answers [--with v:<other>]` (exp-reading#1249): recorded as a `response.text` read. */
function answersShown(
	context: LabContext,
	variant: VariantRecord,
	options: LabShowOptions,
): VerbAnswer {
	const other = options.with?.replace(/^v:/, "");
	if (other !== undefined && !context.records.variants.get(other))
		return refused(context, "show", `no variant v:${other}`, [
			gbenchLine("show", `v:${variant.name}`, "--answers"),
		]);
	// fix-brief-counts: a try is cut only under an explicit --max; graders read it whole
	const maxChars =
		options.maxTokens === undefined
			? Number.POSITIVE_INFINITY
			: options.maxTokens * 4;
	const sides = [variant.name, ...(other ? [other] : [])].map((name) => {
		context.records.reads.add(name, ["response.text"]);
		return answersOf(context, name, maxChars);
	});
	const variationOf = (side: (typeof sides)[number]) =>
		side.variation === "identical"
			? `${side.tries.length}/${side.tries.length} identical`
			: `${side.variation.distinct} distinct of ${side.tries.length} tries`;
	const groupLines = (side: (typeof sides)[number]) =>
		side.groups.length > 1
			? side.groups.map((group) => {
					const ids = group.tries.map((n) => `t:${n}`).join(",");
					return group.departs
						? `  v:${side.variant} ${ids}: departs at line ${group.departs.line}: ${group.departs.text}`
						: `  v:${side.variant} ${ids}: the most common`;
				})
			: [];
	const indent = (text: string) => text.replace(/^/gm, "    ");
	const most = Math.max(...sides.map((side) => side.tries.length));
	const lines = [
		sides.map((side) => `v:${side.variant} ${variationOf(side)}`).join(" · "),
		...sides.flatMap(groupLines),
		...sides.flatMap((side) =>
			gradeCountLines(
				context.records.grades.list({ variant: side.variant }),
			).map((line) => `  v:${side.variant} ${line}`),
		),
	];
	// exp-reading-2#1250: asks under their try; copied spans once per identical group, on its first try
	const notesOf = (side: (typeof sides)[number], n: number) => {
		const note = side.notes[n];
		const first = side.groups.some((group) => group.tries[0] === n);
		return [...(note?.asked ?? []), ...(first ? (note?.copied ?? []) : [])];
	};
	if (sides.length === 1 && sides[0]?.variation === "identical") {
		const only = sides[0];
		lines.push(indent(only.tries[0]?.text ?? ""));
		for (const at of only.tries) lines.push(...notesOf(only, at.n));
	} else
		for (let i = 0; i < most; i++)
			for (const side of sides) {
				const at = side.tries[i];
				lines.push(
					at
						? `  ${tryAddress(side.variant, at.n)}:\n${indent(at.text)}`
						: `  v:${side.variant}: (no t:${i + 1})`,
					...(at ? notesOf(side, at.n) : []),
				);
			}
	return shown(
		context,
		variantAddress(variant.name),
		lines.join("\n"),
		[gbenchLine("show", `v:${variant.name}`, "--brief")],
		{ sides: sides.map(({ notes, ...side }) => side) },
	);
}

function safeRegex(typed: string): RegExp | undefined {
	try {
		return new RegExp(typed, "g");
	} catch {
		return undefined;
	}
}

/** `gbench show lab:<name> | v:<variant>[/t:<n>[/ask:<k>]]`, its options. */
export function labShownFor(
	context: LabContext,
	typed: string,
	options: LabShowOptions,
): VerbAnswer {
	const address = labAddressOf(typed);
	// fixes#D9 (v1-X4): a misnamed lab or variant points to the closest name, a missing try to its variant
	const misnamed = (what: string, kind: "lab" | "variant", name: string) => {
		const lines = misnamedLines(context, kind, name);
		const why = lines.hint ? `no ${what}\n${lines.hint}` : `no ${what}`;
		return refused(context, "show", why, lines.next);
	};
	if (!address)
		return refused(context, "show", `no ${typed}`, ["gbench show --help"]);
	if (address.kind === "lab") {
		const lab = context.records.labs.get(address.lab);
		if (!lab) return misnamed(`lab ${address.lab}`, "lab", address.lab);
		return options.diff ? labDiff(context, lab) : labShown(context, lab);
	}
	const variant = context.records.variants.get(address.variant);
	if (!variant)
		return misnamed(`variant v:${address.variant}`, "variant", address.variant);
	if (address.kind !== "variant")
		return (
			tryShown(context, address) ??
			refused(context, "show", `no ${typed}`, [
				gbenchLine("show", `v:${address.variant}`),
			])
		);
	if (options.answers) return answersShown(context, variant, options);
	if (options.read || options.count)
		return readShown(context, variant, options);
	if (options.diff) return variantDiff(context, variant);
	return variantShown(context, variant);
}

/** A variant's change against its parent as diff lines, cut to `most` (fixes#D9: the peer's brief shows its hunk). */
export function variantDiffLines(
	context: LabContext,
	name: string,
	most: number,
): string[] {
	const variant = context.records.variants.get(name);
	if (!variant) return [];
	const { before, after } = variantFilesOf(context, variant);
	const lines = diffLinesOf(before, after);
	const left = lines.length - most;
	return left > 0
		? [...lines.slice(0, most), `… ${left} more line${left === 1 ? "" : "s"}`]
		: lines;
}
