// One column of a lab's page (call-lab#D3): the call as recorded, or a lab's files as they stand; what would be sent,
// the variant that is, and why it cannot go. The page's read, its copy and its Run all ask here.

import { type Records, Records as RecordsOf } from "../records";
import { NEW_LAB_USER_FILE } from "./consts";
import type { LabReadContext } from "./lab-context";
import {
	fileChangesOf,
	keptEndings,
	type LabFiles,
	snapshotOf,
	UnreadableLabFile,
	type WrittenBody,
} from "./lab-files";
import { type LabIndex, readBody, readFiles, readIndex } from "./lab-folder";
import {
	newVariant,
	type PlannedVariant,
	requiredMissingIn,
} from "./lab-sending";
import { nextVariantName } from "./reading/lab-addresses";

type Lab = NonNullable<ReturnType<Records["labs"]["get"]>>;

export interface Column {
	lab: Lab;
	index: LabIndex;
	of: "recorded" | "files";
	isEdited: boolean;
	/** The variant holding these files; none before the first send. */
	variant?: string;
	/** What a Run of it sends; `written` alone where it cannot be sent. */
	plan?: PlannedVariant;
	/** The body shown and copied. */
	written: WrittenBody;
	/** The variant's name, that one or the one the next send gives. */
	name: string;
	/** Why it cannot be sent as it stands. */
	cannot?: string;
}

/** The last request each lab's files could be read into, so a half-saved file never blanks the page. */
const lastReadOf = (records: LabReadContext["records"]) =>
	RecordsOf.memoryOf(
		records as Records,
		"lab last read",
		() => new Map<string, WrittenBody>(),
	);

/** `<lab>` where no variant has it yet, else the next free one. */
function freeName(context: LabReadContext, lab: Lab): string {
	return context.records.variants.get(lab.name)
		? nextVariantName(lab.name, context.records.variants.takenNames())
		: lab.name;
}

/** The lab's files as read back, and whether they differ from the recorded ones. */
function filesNow(lab: Lab, index: LabIndex, recorded: WrittenBody) {
	const files: LabFiles = keptEndings(
		recorded.files,
		readFiles(lab.folder, index).files,
	);
	// line endings alone are no edit
	const isEdited = fileChangesOf(recorded.files, files).some(
		(each) => each.change !== "line endings only",
	);
	return { files, isEdited };
}

export function isEditedLab(context: LabReadContext, lab: Lab): boolean {
	const recorded = readBody(lab.folder, null);
	if (!recorded) return false;
	const { isEdited } = filesNow(lab, readIndex(lab.folder), recorded);
	// read as recorded again: an edit undone is not the last request read
	if (!isEdited) lastReadOf(context.records).delete(lab.name);
	return isEdited;
}

/** Why a body cannot leave whatever its bytes: a required key missing, or a lab written new with no user turn. */
function unsendable(lab: Lab, files: LabFiles): string | undefined {
	const missing = requiredMissingIn(files);
	if (missing)
		return `params.json's ${missing} is missing: the API requires it`;
	return lab.source.from === "new" && !files[NEW_LAB_USER_FILE]?.trim()
		? `write ${NEW_LAB_USER_FILE} first`
		: undefined;
}

export function columnOf(
	context: LabReadContext,
	lab: Lab,
	of: "recorded" | "files",
): Column | undefined {
	const recorded = readBody(lab.folder, null);
	if (!recorded) return undefined;
	const index = readIndex(lab.folder);
	const variants = context.records.variants.ofLab(lab.name);
	const holding = (files: LabFiles) => {
		const snapshot = snapshotOf(files);
		return variants.find((each) => each.snapshot === snapshot)?.name;
	};
	const now = of === "files" ? filesNow(lab, index, recorded) : undefined;
	const base = { lab, index, of };
	if (!now?.isEdited) {
		if (now) lastReadOf(context.records).delete(lab.name);
		const variant = holding(recorded.files);
		const name = variant ?? freeName(context, lab);
		const cannot = unsendable(lab, recorded.files);
		return {
			...base,
			isEdited: false,
			...(variant ? { variant } : {}),
			written: recorded,
			name,
			...(cannot ? { cannot } : {}),
			plan: {
				name,
				isNew: !variant,
				written: recorded,
				changes: [],
				checks: context.records.tries.answeredOf(name).count === 0,
				free: name === lab.name && !lab.error,
			},
		};
	}
	const variant = holding(now.files);
	// a lab whose baseline is not its own first send names that send as the lab itself, as a resend does
	const isFirst =
		!context.records.variants.get(lab.name) &&
		(!!lab.error || lab.source.from === "variant");
	const name =
		variant ??
		(isFirst
			? lab.name
			: nextVariantName(lab.name, context.records.variants.takenNames()));
	const held = lastReadOf(context.records);
	const shown = (more: Partial<Column>): Column => ({
		...base,
		isEdited: true,
		written: held.get(lab.name) ?? recorded,
		name,
		...(variant ? { variant } : {}),
		...more,
	});
	const sent = variant ? readBody(lab.folder, variant) : undefined;
	let plan: PlannedVariant | "thinking";
	try {
		plan = sent
			? {
					name,
					isNew: false,
					written: sent,
					changes: [],
					checks: false,
					free: false,
				}
			: newVariant(
					lab,
					holding(recorded.files) ??
						(lab.source.from === "variant" ? lab.source.variant : lab.name),
					recorded,
					now.files,
					false,
					name,
					[],
				);
	} catch (error) {
		if (!(error instanceof UnreadableLabFile)) throw error;
		return shown({ cannot: error.message });
	}
	if (plan === "thinking")
		return shown({
			cannot: "an edit before a thinking block: its signature no longer holds",
		});
	held.set(lab.name, plan.written);
	const cannot = unsendable(lab, now.files);
	return shown({ written: plan.written, plan, ...(cannot ? { cannot } : {}) });
}
