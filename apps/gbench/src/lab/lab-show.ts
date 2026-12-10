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
import { answerOf, refused } from "../lib/verb-answers";
import type { LabRecord, TryRecord, VariantRecord } from "../records";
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
	return `  ${address}  answered  ${each.cost === undefined ? "cost —" : moneyText(each.cost)}${took}  ${each.kind === "ask" ? `asked: ${each.question ?? ""}` : firstLineOf(each.response)}`;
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
	const firstTry = tries.find((each) => each.kind === "try");
	return shown(
		context,
		variantAddress(variant.name),
		lines.join("\n"),
		firstTry
			? [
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

function valueAt(value: unknown, path: string): unknown {
	return path
		.replace(/\[(\d+)\]/g, ".$1")
		.split(".")
		.filter(Boolean)
		.reduce<unknown>(
			(held, key) =>
				held && typeof held === "object"
					? (held as Record<string, unknown>)[key]
					: undefined,
			value,
		);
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
			valueAt({ response: each.response, usage: each.usage }, path),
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
						const value = valueAt(
							{ response: each.response, usage: each.usage },
							path,
						);
						const text =
							typeof value === "string" ? value : JSON.stringify(value);
						const count = counter
							? `  (${(text ?? "").match(counter)?.length ?? 0} matches of /${options.count}/)`
							: "";
						return `  ${path}${count}: ${text ?? "not in the reply"}`;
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
