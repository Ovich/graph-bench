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
import { replyMissNote, replyValueAt } from "../lib/reply-paths";
import { answerOf, refused } from "../lib/verb-answers";
import {
	gradeCountLines,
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
import { answersOf } from "./lab-answers";
import type { LabContext } from "./lab-context";
import { fileChangesOf, type WrittenBody } from "./lab-files";
import { readBody, readFiles, readIndex } from "./lab-folder";
import { askedLines, childLines, childrenOf } from "./lab-navigation";
import { resendNextLines } from "./lab-next-lines";
import { filesLines, fillHint } from "./lab-opening";
import { latestMatchOf } from "./lab-reads";
import {
	answerText,
	firstLineOf,
	spentText,
	unknownCosts,
} from "./lab-sending";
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
	/** `--answers --group '<regex>'`: tries grouped by the regex's first capture (exp-reading-3#1253). */
	group?: string;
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

const costText = (tries: TryRecord[]): string =>
	spentText(
		tries.reduce((sum, each) => sum + (each.cost ?? 0), 0),
		tries.filter(
			(each) => each.status === "answered" && each.cost === undefined,
		).length,
	);

function sourceText(lab: LabRecord): string {
	switch (lab.source.from) {
		case "call":
			return `${lab.source.address} (${lab.source.node})`;
		case "variant":
			return `v:${lab.source.variant}`;
		case "new":
			return "written new";
		case "request":
			return `imported request ${lab.source.file}`;
	}
}

/** The lab's spend, all its tries (experiments#D35 (12)); the budget is an experiment's. */
function budgetText(context: LabContext, lab: LabRecord): string {
	const unknown = context.records.variants
		.ofLab(lab.name)
		.flatMap(({ name }) => unknownCosts(context, name)).length;
	return `spent ${spentText(lab.spent, unknown)} on the lab${lab.source.from === "new" ? ` (${NEW_LAB_NO_FREE_TRIES})` : ""}`;
}

const changesText = (changes: LabFileChange[]): string =>
	changes.length
		? changes.map((change) => `${change.file} (${change.change})`).join(", ")
		: "unchanged";

function labShown(context: LabContext, lab: LabRecord): VerbAnswer {
	const index = readIndex(lab.folder);
	const recorded = readBody(lab.folder, null) as WrittenBody;
	const match = latestMatchOf(context, lab);
	const variants = context.records.variants.ofLab(lab.name);
	const hint = fillHint(readFiles(lab.folder, index).files);
	const lines = [
		`lab:${lab.name}  from ${sourceText(lab)}`,
		`match: ${match ? matchWordsOf(match) : variants.length ? "none, its answers are compared with no recorded one" : "not sent yet"}`,
		budgetText(context, lab),
		...(lab.error ? [`the call failed: ${lab.error}`] : []),
		...(index.note ? [index.note] : []),
		`folder: ${lab.folder}`,
		"files:",
		...filesLines(lab.folder, recorded),
		...(hint ? [hint] : []),
		variants.length ? "variants:" : "no variant yet",
		...variants.map((variant) => {
			const tries = context.records.tries.ofVariant(variant.name);
			return `  ${variantAddress(variant.name)}${originWordsOf(variant, lab)}  ${changesText(variant.changes)}  ${tries.length} samples  ${costText(tries)}${variant.match ? `  ${matchWordsOf(variant.match)}` : ""}`;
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
	return lab?.error ? "  from the failed call" : "  original context";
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
		...(address.kind === "try" ? askedLines(tries, address.n) : []),
	];
	const asks = tries.filter(
		(each) => each.kind === "ask" && each.n === address.n,
	).length;
	return shown(
		context,
		about,
		lines.join("\n"),
		// exp-reading-3#1253: a try already asked points to its newest ask; an ask view keeps its own next
		[
			address.kind === "try" && asks > 0
				? gbenchLine(
						"show",
						`${tryAddress(address.variant, address.n)}/ask:${asks}`,
					)
				: gbenchLine(
						"resend",
						tryAddress(address.variant, address.n),
						"--ask",
						"why did you answer this way?",
					),
		],
		{ try: held },
	);
}

/** Two stored requests file by file, the first as before; undefined where one cannot be read. A lab's own first is its recorded body. */
export function requestDiffLines(
	context: Pick<LabContext, "records">,
	before: string,
	after: string,
): string[] | undefined {
	const bodyOf = (name: string) => {
		const variant = context.records.variants.get(name);
		const folder = variant && context.records.labs.get(variant.lab)?.folder;
		if (!variant || !folder) return undefined;
		return (
			readBody(folder, name) ??
			(name === variant.lab ? readBody(folder, null) : undefined)
		);
	};
	const [old, now] = [bodyOf(before), bodyOf(after)];
	return old && now ? diffLinesOf(old.files, now.files) : undefined;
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
		// a variant's diff is read, never a send's prompt: what it changed was sent, or is the version's
		about.startsWith("v:")
			? [gbenchLine("show", about)]
			: resendNextLines(context, about.replace(/^lab:/, "")).next,
		{ changes },
	);
}

function labDiff(context: LabContext, lab: LabRecord): VerbAnswer {
	const index = readIndex(lab.folder);
	const parent = readBody(lab.folder, index.base);
	const { files, ignored } = readFiles(lab.folder, index);
	const held = index.base && context.records.variants.get(index.base);
	// nothing edited since: the change is the one that variant came with
	if (held && !fileChangesOf(parent?.files ?? {}, files).length)
		return variantDiff(context, held);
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
			? ["no path varies between the samples"]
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
			`${variantAddress(variant.name)}  ${tries.length} answered samples`,
			...lines,
		].join("\n"),
		[gbenchLine("show", `v:${variant.name}`)],
		{ paths: shownPaths, tries: tries.length },
	);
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
	let group: RegExp | undefined;
	if (options.group !== undefined) {
		try {
			group = new RegExp(options.group);
		} catch (error) {
			return refused(
				context,
				"show",
				`bad --group regex: ${(error as Error).message}`,
				[gbenchLine("show", `v:${variant.name}`, "--answers")],
			);
		}
	}
	// fix-brief-counts: a try is cut only under an explicit --max; graders read it whole
	const maxChars =
		options.maxTokens === undefined
			? Number.POSITIVE_INFINITY
			: options.maxTokens * 4;
	const sides = [variant.name, ...(other ? [other] : [])].map((name) => {
		context.records.reads.add(name, ["response.text"]);
		return answersOf(context, name, maxChars, group);
	});
	const variationOf = (side: (typeof sides)[number]) =>
		side.variation === "identical"
			? `${side.tries.length}/${side.tries.length} identical`
			: `${side.variation.distinct} distinct of ${side.tries.length} samples`;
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
		// fix-group-config-show: with --group the grouped block stands in for the identical groups' departs lines
		...(group ? [] : sides.flatMap(groupLines)),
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
	if (group)
		for (const side of sides) {
			lines.push(`  v:${side.variant} group '${options.group}'`);
			const grouped = side.grouped ?? [];
			for (const each of grouped)
				lines.push(
					`    ${each.value} ×${each.count}  ${each.tries.map((n) => `t:${n}`).join(" ")}`,
				);
			const none = grouped.find((each) => each.value === "(none)")?.count ?? 0;
			const total = grouped.reduce((sum, each) => sum + each.count, 0);
			if (none * 2 > total)
				lines.push("    most samples didn't match: try a looser regex");
		}
	else if (sides.length === 1 && sides[0]?.variation === "identical") {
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
	// the call addresses' `:response` / `:system` block aliases, on a try or an ask (trace#1264)
	const alias = /^(v:.+\/t:\d+(?:\/ask:\d+)?):(response|system)$/.exec(typed);
	const address = labAddressOf(alias?.[1] ?? typed);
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
		if (options.answers) {
			const [first] = context.records.variants.ofLab(lab.name);
			return refused(
				context,
				"show",
				"--answers reads a variant's samples: gbench show v:<variant> --answers",
				[
					first
						? gbenchLine("show", `v:${first.name}`, "--answers")
						: gbenchLine("resend", lab.name),
				],
			);
		}
		return options.diff ? labDiff(context, lab) : labShown(context, lab);
	}
	const variant = context.records.variants.get(address.variant);
	if (!variant)
		return misnamed(`variant v:${address.variant}`, "variant", address.variant);
	if (address.kind !== "variant") {
		const held = tryShown(context, address);
		if (held && alias?.[2] === "system")
			return refused(
				context,
				"show",
				`${alias[1]} has no system prompt of its own: a try sends its variant's request files`,
				[gbenchLine("show", `v:${address.variant}`, "--diff")],
			);
		const reply = (held?.data as { try: TryRecord } | undefined)?.try;
		if (reply && alias)
			return shown(
				context,
				typed,
				answerText(reply.response) || "—",
				[gbenchLine("show", alias[1] as string)],
				{ try: reply },
			);
		return (
			held ??
			refused(context, "show", `no ${typed}`, [
				gbenchLine("show", `v:${address.variant}`),
			])
		);
	}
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
