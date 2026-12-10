// What the lab's header says of a request it holds only approximately (capture-hook#D9, field-019#D4): a lab opened from
// a call the hook did not see says so (prototype `lab-rebuilt`), in the words the bench served.
import type { LabDetail } from "@graph-bench/contracts";
import { labIsRebuilt } from "./lab-fidelity";

export function LabNote(props: { lab: Pick<LabDetail, "note" | "capture"> }) {
	const { lab } = props;
	if (!lab.note) return null;
	const rebuilt = labIsRebuilt(lab);
	return (
		<div
			className="labnote"
			data-component={rebuilt ? "lab-rebuilt" : undefined}
			data-testid={rebuilt ? "lab-rebuilt" : "lab-approximate"}
		>
			{lab.note}
		</div>
	);
}
