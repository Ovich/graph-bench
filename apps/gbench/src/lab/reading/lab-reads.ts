// What a lab's reads share: its latest match, its note, and the labs opened from a call (call-labs#D25, #D27).
import type { CallLab, MatchVerdict } from "@graph-bench/contracts";
import { isHookOffFor } from "../../capture/reading";
import type { LabRecord } from "../../records/reader";
import { CAPTURE_FOR_EXACT_LAB } from "./consts";
import type { LabReadContext } from "./lab-context";
import { readIndex } from "./lab-folder";
import { nothingToCompare } from "./planned-variant";

/** A lab's latest match verdict (call-labs#D16): its newest variant that has one; opened from a variant, it never has. */
export function latestMatchOf(
	context: LabReadContext,
	lab: LabRecord,
): MatchVerdict | undefined {
	return (
		context.records.variants
			.ofLab(lab.name)
			.map((variant) => variant.match)
			.filter((match) => match !== undefined)
			.at(-1) ??
		(lab.source.from === "variant" ? nothingToCompare(lab) : undefined)
	);
}

/**
 * The lab's own note (a lab opened from a call the hook did not see says it is approximate), when its folder has one;
 * a rebuilt lab whose server has capture off now ends it with the way to an exact one (field-019#D3, D4, US4).
 */
export function noteOf(
	context: LabReadContext,
	lab: LabRecord,
): string | undefined {
	try {
		const { note, capture } = readIndex(lab.folder);
		const rebuilt = capture === "stream" || capture === "state";
		return note &&
			rebuilt &&
			lab.source.from === "call" &&
			isHookOffFor(context.records, lab.source.graphId)
			? `${note} · ${CAPTURE_FOR_EXACT_LAB}`
			: note;
	} catch {
		return undefined;
	}
}

/** `CallDetail.labs` (call-labs#D25, #D27): the labs opened from a call, their latest match. */
export function labsOfCall(
	context: LabReadContext,
	call: { graphId: string; run: string; n: number },
): CallLab[] {
	const address = `${call.graphId}/${call.run}/${String(call.n).padStart(4, "0")}`;
	return context.records.labs
		.list()
		.filter(
			(lab) => lab.source.from === "call" && lab.source.address === address,
		)
		.map((lab) => {
			const match = latestMatchOf(context, lab);
			return { name: lab.name, ...(match ? { match } : {}) };
		});
}
