// The lab family's `next:` lines (fixes#D8, D10): a resend is offered only when the verb's own checks and the
// experiment's gate (its read-only twin) would let it go; otherwise the line that lifts what stops it.
import { gbenchLine } from "../lib/command-lines";
import type { LabContext } from "./lab-context";
import { sendCheckOf } from "./lab-sending";

/** A resend's `next:` lines and, when the lab's files must change first, the hint that says so. */
export interface ResendLines {
	next: string[];
	hint?: string;
}

/** `gbench resend <typed>` when it would go; else the refusal's own `next:`, a failed call's lab told to edit its files. */
export function resendNextLines(
	context: LabContext,
	typed: string,
): ResendLines {
	const checked = sendCheckOf(context, typed);
	if (checked.sendable) return { next: [gbenchLine("resend", typed)] };
	const lab = context.records.labs.get(typed);
	return {
		next: checked.next,
		...(lab?.error
			? {
					hint: `hint: edit the files in ${lab.folder}, then: ${gbenchLine("resend", typed)}`,
				}
			: {}),
	};
}
