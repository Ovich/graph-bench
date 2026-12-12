// A lab or variant named wrong (fixes#D9, v1-X4): the closest known name as the `next:`, else the project's labs.
import { gbenchLine } from "../lib/command-lines";
import { closestName } from "../lib/verb-table";
import type { LabContext } from "./lab-context";

/** The `next:` lines of a misnamed lab or variant, and the hint listing the labs when no name is close. */
export interface MisnamedLines {
	next: string[];
	hint?: string;
}

/** A lab or variant typo's `next:` (fixes#D9, v1-X4): the closest name, else the project's labs as a hint. */
export function misnamedLines(
	context: LabContext,
	kind: "lab" | "variant",
	typed: string,
): MisnamedLines {
	const labs = context.records.labs.list().map((lab) => lab.name);
	// a lab's first variant exists once it is sent: the send makes it
	if (kind === "variant" && labs.includes(typed))
		return {
			next: [gbenchLine("resend", typed)],
			hint: `lab:${typed} is not sent yet`,
		};
	const known =
		kind === "lab"
			? labs
			: labs.flatMap((lab) => [
					lab,
					...context.records.variants.ofLab(lab).map((each) => each.name),
				]);
	const closest = closestName(typed, known);
	if (closest)
		return {
			next: [
				gbenchLine("show", kind === "lab" ? `lab:${closest}` : `v:${closest}`),
			],
		};
	return {
		next: ["gbench lab --help"],
		...(labs.length ? { hint: `labs: ${labs.join(", ")}` } : {}),
	};
}
