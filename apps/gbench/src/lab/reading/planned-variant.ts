// What a lab's files would send as they stand: the variant they make, whether it is free, what it lacks, and what its
// answers can be compared with. Nothing is sent nor kept here.

import type { LabFileChange, MatchVerdict } from "@graph-bench/contracts";
import type { LabRecord } from "../../records/reader";
import {
	FREE_TRIES,
	NEW_LAB_SYSTEM_FILE,
	NEW_LAB_USER_FILE,
	REQUIRED_KEYS,
} from "./consts";
import {
	bodyChangesOf,
	fileChangesOf,
	fileOfSpan,
	type LabFiles,
	missingParams,
	onlyFills,
	type WrittenBody,
} from "./lab-files";
import { type BodyChange, splicedBody } from "./request-body";

/** One variant a resend sends: the baseline, more tries of one, or a new one. */
export interface PlannedVariant {
	name: string;
	isNew: boolean;
	parent?: string;
	written: WrittenBody;
	changes: LabFileChange[];
	/** The match check runs on its try 1 (call-labs#D16). */
	checks: boolean;
	/** The baseline unchanged within its free tries (call-labs#D19). */
	free: boolean;
	/** The why of the version it carries to a lab it was never sent on (lab/version-carried.ts); its send records it. */
	why?: string;
}

/** Whether a send is free (experiments#D12): the unchanged baseline within its free tries, the planned --n included. */
export function isFreeSend(
	plan: Pick<PlannedVariant, "free">,
	n: number,
	triesSoFar: number,
): boolean {
	return plan.free && triesSoFar + n <= FREE_TRIES;
}

/** The changes a send makes to its parent's body; the thinking rule applied (call-labs#D3, PD64). */
function bodyChanges(
	parent: WrittenBody,
	files: LabFiles,
	dropThinking: boolean,
): BodyChange[] | "thinking" {
	const changes = bodyChangesOf(parent, files);
	const firstEdit = Math.min(
		...changes.flatMap((change) => {
			if (change.kind !== "block") return [];
			const span = parent.spans.find((each) => each.address === change.address);
			return span ? [span.start] : [];
		}),
	);
	const thinkingAfter = parent.spans.filter(
		(span) =>
			(span.type === "thinking" || span.type === "redacted_thinking") &&
			span.start > firstEdit,
	);
	if (thinkingAfter.length === 0) return changes;
	if (!dropThinking) return "thinking";
	return [
		...changes,
		...thinkingAfter.map(
			(span): BodyChange => ({ kind: "drop-block", address: span.address }),
		),
	];
}

export function newVariant(
	lab: LabRecord,
	parentName: string | undefined,
	parent: WrittenBody,
	labFiles: LabFiles,
	dropThinking: boolean,
	name: string,
	drops: BodyChange[],
): PlannedVariant | "thinking" {
	const edits = bodyChanges(parent, labFiles, dropThinking);
	if (edits === "thinking") return "thinking";
	// D38: a lab written new sends no empty system, and stores what it sends (D32)
	const emptyNew =
		lab.source.from === "new" && !labFiles[NEW_LAB_SYSTEM_FILE]?.trim();
	// exp-reading#1249: a --without block once, even when the thinking rule or D38 drops it too
	const dropped = new Set(
		edits.flatMap((each) => (each.kind === "drop-block" ? [each.address] : [])),
	);
	const keyDropped = (key: string) =>
		(key === "system" && emptyNew) ||
		edits.some((each) => each.kind === "drop-key" && each.key === key);
	const extra = drops.filter((each) =>
		each.kind === "drop-block"
			? !dropped.has(each.address)
			: each.kind !== "drop-key" || !keyDropped(each.key),
	);
	// a whole turn dropped takes its blocks' own drops (the thinking rule's) with it
	const turns = extra.flatMap((each) =>
		each.kind === "drop-block" && !each.address.includes(".")
			? [each.address]
			: [],
	);
	const changes: BodyChange[] = [
		...edits.filter(
			(each) =>
				each.kind !== "drop-block" ||
				!turns.some((turn) => each.address.startsWith(`${turn}.`)),
		),
		...extra,
		...(emptyNew ? [{ kind: "drop-key", key: "system" } as const] : []),
	];
	const spliced = splicedBody(parent, changes);
	// the variant's files are what it sent: the dropped blocks' files left out, the lab's own untouched
	const gone = new Set(
		parent.spans
			.filter((span) =>
				drops.some(
					(each) =>
						(each.kind === "drop-block" &&
							(each.address === span.address ||
								span.address.startsWith(`${each.address}.`))) ||
						(each.kind === "drop-key" &&
							span.address.startsWith(`${each.key}[`)),
				),
			)
			.map(fileOfSpan),
	);
	const files = Object.fromEntries(
		Object.entries(labFiles).filter(([file]) => !gone.has(file)),
	);
	const fileChanges = fileChangesOf(parent.files, files);
	return {
		name,
		isNew: true,
		...(parentName ? { parent: parentName } : {}),
		written: { ...spliced, files },
		changes: fileChanges,
		checks:
			lab.source.from === "call" &&
			!lab.error &&
			onlyFills(parent.files, files, fileChanges),
		free: false,
	};
}

/** The first key the API requires that the files still hold as missing (call-labs#D18, D38). */
export function requiredMissingIn(files: LabFiles): string | undefined {
	return missingParams(files).find((key) => REQUIRED_KEYS.includes(key));
}

export const sendable = (lab: LabRecord, files: LabFiles): boolean =>
	!requiredMissingIn(files) &&
	(lab.source.from !== "new" || !!files[NEW_LAB_USER_FILE]?.trim());

/** Why a lab's sends are compared with nothing, whatever they answer (call-labs#D14, #D16); undefined for a call's lab. */
export function nothingToCompare(lab: LabRecord): MatchVerdict | undefined {
	// call-labs#D14: a failed call's lab compares with nothing, whatever its first send answered
	if (lab.error)
		return { verdict: "nothing to compare", why: "the call failed" };
	// call-labs#D16: a lab with no call to compare says so at its first send, whatever it answered
	if (lab.source.from !== "call")
		return {
			verdict: "nothing to compare",
			why:
				lab.source.from === "variant"
					? `opened from v:${lab.source.variant}`
					: lab.source.from === "request"
						? "an imported request"
						: lab.source.from === "replay"
							? "a replay's call"
							: "a lab written by hand",
		};
	return undefined;
}
