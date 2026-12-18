// Where a case comes from (recorded-cases): an experiment's cases are the graph's own recorded calls, never requests
// written or imported by hand. A lab traces back through its variants to the call it was opened from, or to nothing.
import type { LabRecord, Records } from "../records";

/** A case's origin: the recorded call it traces to, or what it was made from instead. */
export type CaseOrigin =
	| { recorded: true; address: string; node: string; n: number }
	| { recorded: false; from: "new" | "request"; detail?: string };

type OriginRecords = Pick<Records, "labs" | "variants">;

/** Follows a lab's source through its variants (a cycle or a missing link reads as not recorded). */
export function originOf(
	records: OriginRecords,
	lab: LabRecord,
	seen = new Set<string>(),
): CaseOrigin {
	const source = lab.source;
	if (source.from === "call")
		return {
			recorded: true,
			address: source.address,
			node: source.node,
			n: source.n,
		};
	if (source.from === "request")
		return { recorded: false, from: "request", detail: source.file };
	if (source.from === "new") return { recorded: false, from: "new" };
	if (seen.has(lab.name)) return { recorded: false, from: "new" };
	seen.add(lab.name);
	const parent = records.labs.get(
		records.variants.get(source.variant)?.lab ?? "",
	);
	return parent
		? originOf(records, parent, seen)
		: { recorded: false, from: "new" };
}

/** In words, short: "recorded run r4, call 2", or "not from the graph: imported request x.json". */
export function originWords(origin: CaseOrigin): string {
	if (origin.recorded) {
		const run = origin.address.split("/")[1] ?? "?";
		return `recorded run ${run}, call ${origin.n}`;
	}
	return origin.from === "request"
		? `not from the graph: imported request${origin.detail ? ` ${origin.detail}` : ""}`
		: "not from the graph: written by hand";
}

/** The labs among these that don't trace to a recorded call. */
export const unrecordedOf = (records: OriginRecords, labs: LabRecord[]) =>
	labs.filter((lab) => !originOf(records, lab).recorded);
