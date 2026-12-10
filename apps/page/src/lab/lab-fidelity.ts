// What a lab's header says of its request (field-017#D7): `exact` only when it was opened from a call whose request is
// the bytes that went; a lab with an approximation note, or opened from nothing, is `approximate`.
import type { LabDetail } from "@graph-bench/contracts";

export function labFidelityOf(
	lab: Pick<LabDetail, "source" | "note">,
): "exact" | "approximate" {
	return lab.note || lab.source.from === "new" ? "approximate" : "exact";
}

/** A lab opened from a call the hook did not see (its stream's or its state's): the panel says so, with the way to an exact one (field-019#D4). */
export function labIsRebuilt(lab: Pick<LabDetail, "capture">): boolean {
	return lab.capture === "stream" || lab.capture === "state";
}
