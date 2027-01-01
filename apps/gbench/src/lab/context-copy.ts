// Copy ↑ and `--find` on a call (call-labs#D6, #D23, D35 (3), (6), (7)): the context up to a block as `{headers,
// body}` from the call's rebuild, checked sendable or said why not; the blocks holding some words, as `--patch` takes them.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { LabContext } from "./lab-context";
import { COPIES_DIR } from "./reading/consts";
import { contextCopyOf } from "./reading/context-copy";
import { type FoundCall, foundCall, rebuiltOf } from "./reading/found-call";
import { callAddressOf } from "./reading/lab-addresses";

/** Writes the copy to `path`; what went wrong, in words, when it could not (v1-F1: refused, never a 500). */
export function copyWriteFailureOf(
	path: string,
	whole: string,
): string | undefined {
	const folder = dirname(path);
	if (!existsSync(folder))
		return `--out: no folder ${folder}: make it first, or name a file in a folder that exists`;
	try {
		writeFileSync(path, whole);
		return undefined;
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		return `--out: could not write ${path}: ${why}`;
	}
}

/** `gbench show '<call>:<block>' --up-to [--check] [--out <file>]`. */
export function copiedUpTo(
	context: LabContext,
	typed: string,
	options: { check?: boolean; out?: string },
): VerbAnswer {
	const address = callAddressOf(typed);
	if (!address?.block)
		return refused(
			context,
			"show",
			`--up-to takes a block: '<call>:messages[0].content[0]', not ${typed}`,
			["gbench show --help"],
		);
	const call = typed.slice(0, typed.lastIndexOf(":"));
	const copy = contextCopyOf(context, call, address.block);
	if (typeof copy === "string")
		return refused(context, "show", copy, ["gbench show --help"]);
	const verdict = copy.sendable
		? "sendable"
		: `context, not sendable: ${copy.why}`;
	const whole = JSON.stringify(
		{ headers: copy.headers, body: copy.body },
		null,
		2,
	);
	const lines = [
		...(options.check || options.out ? [verdict] : []),
		...copy.added.map((added) => `added: ${added}`),
	];
	if (options.out) {
		const path = resolve(context.folder, options.out);
		const failure = copyWriteFailureOf(path, whole);
		if (failure)
			return refused(context, "show", failure, [copyOutLine(context, typed)]);
		lines.push(`written ${path}`);
	} else lines.push(whole);
	return answerOf(
		context,
		"copy",
		lines.join("\n"),
		[gbenchLine("lab", call, "--as", `${address.graphId}_${address.n}`)],
		EXIT.done,
		copy,
	);
}

/** `gbench show '<call>[:<block>]' --find 'words'`: each block holding them and its `--patch` fragment. */
export function foundWords(
	context: LabContext,
	typed: string,
	words: string,
): VerbAnswer {
	const address = callAddressOf(typed);
	const found: FoundCall | string = address
		? foundCall(context, address)
		: `${typed} is not a call`;
	if (typeof found === "string")
		return refused(context, "show", found, ["gbench show --help"]);
	const rebuilt = rebuiltOf(found);
	if (!rebuilt)
		return refused(
			context,
			"show",
			`${found.address}: its request is not in the stream`,
			["gbench show --help"],
		);
	const body = rebuilt.written.body;
	const hits = rebuilt.written.spans.flatMap((span) => {
		if (address?.block && span.address !== address.block) return [];
		const value = JSON.parse(
			body.subarray(span.start, span.end).toString("utf8"),
		);
		const text = typeof value === "string" ? value : JSON.stringify(value);
		return text.includes(words) ? [span.address] : [];
	});
	const lines = hits.length
		? hits.flatMap((at) => [
				at,
				`  --patch: ${JSON.stringify([{ at, old: words, new: words }])}`,
			])
		: [`"${words}" is in no block of ${found.address}`];
	return answerOf(
		context,
		"find",
		lines.join("\n"),
		[
			gbenchLine(
				"lab",
				found.address,
				"--as",
				`${address?.graphId ?? "call"}_${address?.n ?? 1}`,
			),
		],
		EXIT.done,
		{ blocks: hits },
	);
}

/**
 * The `--out` form of a copy (fixes#D9, v1-X10): a file under the records folder's copies (never the project's,
 * PD85), the folder made so the line runs as printed.
 */
export function copyOutLine(context: LabContext, typed: string): string {
	const folder = join(context.records.project.recordsFolder, COPIES_DIR);
	mkdirSync(folder, { recursive: true });
	const call = typed.replace(/:[^/]*$/, "").replaceAll("/", "_");
	return gbenchLine(
		"show",
		typed,
		"--up-to",
		"--out",
		join(folder, `${call}.json`),
	);
}
