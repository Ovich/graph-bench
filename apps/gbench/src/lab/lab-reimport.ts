// A Messages body brought into a lab (from-request#1255, lab-tags#1256): checked once for both a new lab and a lab
// that exists; into an existing lab it becomes the lab's next variant, unsent, the recorded body never rewritten.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { type HeldVersion, ORIGINAL } from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { answerOf } from "../lib/verb-answers";
import { importedWhy, type LabRecord } from "../records";
import { spansOfBody } from "./captured-body-spans";
import { MISSING_IN_REQUEST } from "./consts";
import { nextVariantName } from "./lab-addresses";
import type { LabContext } from "./lab-context";
import {
	fileChangesOf,
	filesOfBody,
	snapshotOf,
	type WrittenBody,
} from "./lab-files";
import {
	readBody,
	readFiles,
	readIndex,
	storeVariant,
	writeFiles,
	writeIndex,
} from "./lab-folder";

/** The file's text as a Messages body, its `stream` dropped so the sender's holds; else the refusal's words. */
export function requestBodyOf(
	text: string | undefined,
	file: string,
): { object: Record<string, unknown>; body: Buffer } | string {
	let value: unknown;
	try {
		value = JSON.parse(text ?? "");
	} catch {}
	const object =
		value && typeof value === "object" && !Array.isArray(value)
			? (value as Record<string, unknown>)
			: undefined;
	if (!object || !Array.isArray(object.messages) || !object.messages.length)
		return `${file}: not a Messages request body (a JSON object with a non-empty messages array)`;
	const { stream, ...rest } = object;
	const body = Buffer.from(
		stream === undefined ? (text as string) : JSON.stringify(rest),
		"utf8",
	);
	return { object, body };
}

/** The body as a lab's files, each block found where it is (capture-hook#D9). */
export function writtenOfRequest(body: Buffer): WrittenBody {
	const spanned = { body, spans: spansOfBody(body) };
	return { ...spanned, files: filesOfBody(spanned, MISSING_IN_REQUEST) };
}

/**
 * A lab brought in from a request and never sent: its request is stored as its first variant, named as the lab, before
 * the next one is, so that it stays the original whichever is sent first.
 */
export function keptOriginal(
	context: LabContext,
	lab: LabRecord,
	recorded: WrittenBody | undefined,
): string | undefined {
	if (lab.source.from !== "request" || lab.error || !recorded) return undefined;
	if (!context.records.variants.get(lab.name)) {
		storeVariant(lab.folder, lab.name, recorded);
		context.records.variants.add({
			name: lab.name,
			lab: lab.name,
			snapshot: snapshotOf(recorded.files),
			changes: [],
			request: JSON.parse(recorded.body.toString("utf8")) as unknown,
		});
	}
	return lab.name;
}

/**
 * The original of labs brought in from requests and never sent, as a version: each lab's own request, stored as its
 * original where it was not yet. `--from original` and `--version original` take it before it is sent; once sent, the
 * experiment's own versions hold it.
 */
export function unsentOriginalOf(
	context: LabContext,
	labs: readonly LabRecord[],
	/** A dry look: what would be stored, worked out, nothing written. */
	dry = false,
): HeldVersion | undefined {
	const kept = labs.flatMap((lab) => {
		const recorded = readBody(lab.folder, null);
		if (dry) {
			const held = context.records.variants.get(lab.name);
			if (held) return [held];
			// as keptOriginal would store it
			return lab.source.from === "request" && !lab.error && recorded
				? [
						{
							name: lab.name,
							lab: lab.name,
							snapshot: snapshotOf(recorded.files),
							changes: [],
							created: context.clock().toISOString(),
						},
					]
				: [];
		}
		const name = keptOriginal(context, lab, recorded);
		const variant = name && context.records.variants.get(name);
		return variant ? [variant] : [];
	});
	const newest = kept.at(-1);
	if (!newest) return undefined;
	return {
		key: ORIGINAL,
		name: "the original",
		cases: new Map(kept.map((variant) => [variant.lab, variant])),
		caseOfLab: new Map(kept.map((variant) => [variant.lab, variant.lab])),
		variants: kept,
		newest,
		apart: [],
		address: ORIGINAL,
		label: "the original",
	};
}

/**
 * The original for these labs: the experiment's own where a lab has a request of it, each other lab's own request
 * brought in and never sent beside it. The original sent elsewhere leaves a lab imported since its original all the same.
 */
export function originalFor(
	context: LabContext,
	held: HeldVersion | undefined,
	labs: readonly LabRecord[],
	dry = false,
): HeldVersion | undefined {
	const without = labs.filter(
		(lab) => !held?.variants.some((variant) => variant.lab === lab.name),
	);
	const unsent = without.length
		? unsentOriginalOf(context, without, dry)
		: undefined;
	if (!held || !unsent) return held ?? unsent;
	return {
		...held,
		cases: new Map([...held.cases, ...unsent.cases]),
		caseOfLab: new Map([...held.caseOfLab, ...unsent.caseOfLab]),
		variants: [...held.variants, ...unsent.variants],
	};
}

/** `lab --from-request <file> --as <an existing lab>`: the request as the lab's next variant, or "unchanged". */
export function reimported(
	context: LabContext,
	lab: LabRecord,
	body: Buffer,
	file: string,
	taken: string[],
): VerbAnswer {
	const index = readIndex(lab.folder);
	const compared = readBody(lab.folder, index.base);
	const written = writtenOfRequest(body);
	const from = index.base ? `v:${index.base}` : "the lab's recorded request";
	const data = { lab: lab.name, folder: lab.folder };
	const snapshot = snapshotOf(written.files);
	// the same request again, whichever of the lab's it is: the lab holds that one now
	const equal = context.records.variants
		.ofLab(lab.name)
		.findLast((each) => each.snapshot === snapshot)?.name;
	/** The lab's files become the import's: one it no longer has is removed, never left as `ignored:`. */
	const holds = (base: string) => {
		const { files } = written;
		for (const old of index.files)
			if (!(old in files)) rmSync(join(lab.folder, old), { force: true });
		writeFiles(lab.folder, files);
		writeIndex(lab.folder, { ...index, files: Object.keys(files), base });
	};
	const isAgain = equal !== undefined && equal !== index.base;
	if (isAgain) holds(equal);
	if (isAgain || (compared && snapshotOf(compared.files) === snapshot)) {
		const whose = equal ?? index.base;
		return answerOf(
			context,
			"lab",
			`lab ${lab.name}  unchanged: ${file} is ${whose ? `v:${whose}'s request` : "the lab's recorded request"}${isAgain ? ", which the lab holds again" : ""}`,
			[gbenchLine("show", `lab:${lab.name}`)],
			EXIT.done,
			data,
		);
	}
	const name = nextVariantName(lab.name, taken);
	const original = index.base ?? keptOriginal(context, lab, compared);
	const held = readFiles(lab.folder, index).files;
	const unsent =
		compared !== undefined && snapshotOf(held) !== snapshotOf(compared.files);
	const changes = fileChangesOf(compared?.files ?? {}, written.files);
	storeVariant(lab.folder, name, written);
	context.records.variants.add({
		name,
		lab: lab.name,
		...(original ? { parent: original } : {}),
		snapshot,
		why: importedWhy(file),
		changes,
		request: JSON.parse(body.toString("utf8")) as unknown,
	});
	holds(name);
	return {
		...answerOf(
			context,
			"lab",
			[
				`lab ${lab.name}  v:${name} from ${from}  imported ${file}`,
				...changes.map((each) => `  changed ${each.file}  ${each.change}`),
				...(unsent ? ["the lab's unsent edits were replaced"] : []),
			].join("\n"),
			[gbenchLine("show", `v:${name}`)],
			EXIT.done,
			data,
		),
		address: `gbench://${context.records.project.name}/lab:${lab.name}`,
		acted: true,
	};
}
