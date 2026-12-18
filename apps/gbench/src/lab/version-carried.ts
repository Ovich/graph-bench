// A version's request on a lab it was never sent on (criterion-verdicts T8): its edit, as it was made on another lab,
// applied to the original there. Versions are told apart by their edit, so the request it makes is that version's; a
// confirm then needs no send from the app. When the edited text differs there, nothing is guessed: the reason says what
// to send instead.
import { type HeldVersion, ORIGINAL } from "../experiment";
import type { LabRecord } from "../records";
import type { LabContext } from "./lab-context";
import type { LabFiles } from "./lab-files";
import { readBody, readIndex } from "./lab-folder";
import {
	type PlannedVariant,
	type PreparedSend,
	plannedVariants,
} from "./lab-sending";

/** Its why, as a send records it; none when the version is told by its edit alone. */
const whyOf = (version: HeldVersion): string | undefined =>
	version.key.startsWith("why:") ? version.key.slice("why:".length) : undefined;

/** A request's files as stored: the lab's recorded body when it is the lab's own. */
const filesOf = (lab: LabRecord, variant: string): LabFiles | undefined =>
	(
		readBody(lab.folder, variant) ??
		(variant === lab.name ? readBody(lab.folder, null) : undefined)
	)?.files;

/** The version's edit: the files its request changed against the one it was made from, on a lab that has both. */
function editOf(
	context: LabContext,
	version: HeldVersion,
): { from: LabFiles; to: LabFiles; on: string } | undefined {
	for (const variant of version.variants) {
		const lab = context.records.labs.get(variant.lab);
		const parent = variant.parent ?? undefined;
		if (!lab || !parent) continue;
		const from = filesOf(lab, parent);
		const to = filesOf(lab, variant.name);
		if (from && to) return { from, to, on: lab.name };
	}
	return undefined;
}

/**
 * What `version` would send on `lab`, which has no request of it: its edit applied to `original`'s request there (the
 * lab's own when the original was never sent on it); else why not, the line to run instead in it.
 */
export function carriedPlanOf(
	context: LabContext,
	lab: LabRecord,
	version: HeldVersion,
	original: HeldVersion | undefined,
): { send: PreparedSend; plan: PlannedVariant } | string {
	const why = whyOf(version);
	const fromApp = `${version.address} has no request on ${lab.name}: send it from your code${why ? ` under its why '${why}'` : ""}`;
	if (version.key === ORIGINAL) return ownPlanOf(context, lab) ?? fromApp;
	const edit = editOf(context, version);
	if (!edit) return fromApp;
	const base =
		original?.variants.findLast((each) => each.lab === lab.name)?.name ??
		lab.name;
	const before = filesOf(lab, base);
	if (!before) return fromApp;
	const files: Record<string, string> = { ...before };
	const edited = [
		...new Set([...Object.keys(edit.from), ...Object.keys(edit.to)]),
	].filter((file) => edit.from[file] !== edit.to[file]);
	for (const file of edited) {
		if (before[file] !== edit.from[file])
			return `${version.address}'s edit of ${file} was made on other text than ${lab.name}'s (on ${edit.on}): ${fromApp.split(": ")[1]}`;
		const after = edit.to[file];
		if (after === undefined) delete files[file];
		else files[file] = after;
	}
	const index = {
		...readIndex(lab.folder),
		base: base === lab.name ? null : base,
	};
	const plans = plannedVariants(context, lab, index, files, false);
	if (typeof plans === "string") return plans;
	const plan = plans.at(-1);
	if (!plan?.isNew) return fromApp;
	return {
		send: {
			lab,
			index,
			files,
			edits: {},
			ignored: [],
			without: [],
			direct: false,
			plans: [{ ...plan, ...(why ? { why } : {}) }],
		},
		plan: { ...plan, ...(why ? { why } : {}) },
	};
}

/**
 * recorded-cases: the original on a recorded call's lab it was never sent on is the lab's own request, as recorded; a
 * lab imported or written by hand has no such record, so the app sends it.
 */
function ownPlanOf(
	context: LabContext,
	lab: LabRecord,
): { send: PreparedSend; plan: PlannedVariant } | undefined {
	if (lab.source.from !== "call") return undefined;
	const files = filesOf(lab, lab.name);
	if (!files) return undefined;
	const index = { ...readIndex(lab.folder), base: null };
	const plans = plannedVariants(context, lab, index, files, false);
	if (typeof plans === "string") return undefined;
	const plan = plans.at(-1);
	if (!plan?.isNew) return undefined;
	return {
		send: {
			lab,
			index,
			files,
			edits: {},
			ignored: [],
			without: [],
			direct: false,
			plans: [plan],
		},
		plan,
	};
}
