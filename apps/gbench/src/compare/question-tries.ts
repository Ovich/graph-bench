// A question tried on outputs there are already, free: whether its reader or its check gives anything on them. One that gives
// nothing would leave out every sample, and say so only once the replays are paid for.
import type { RubricCriterion } from "@graph-bench/contracts";
import type { SampleRecord } from "../records";
import { marksOf } from "./checks";
import { isEmptyText, samplesRead } from "./sample-reading";

/** An output a question can do nothing with: its case, and why. */
export interface GivesNothing {
	case: string;
	why: string;
}

interface Scripts {
	recordsFolder: string;
	self: readonly string[];
	references?: Record<string, unknown>;
}

/** The outputs on which a question has nothing to ask of: what its judges would read, or what its check says. */
export function givesOn(
	{ nodes, check, reader }: RubricCriterion,
	samples: readonly SampleRecord[],
	scripts: Scripts,
): GivesNothing[] {
	const nothing = (sample: SampleRecord, why: string) => [
		{ case: sample.caseName, why },
	];
	if (check) {
		const { marks, failed } = marksOf(samples, check, nodes, scripts);
		return samples.flatMap((sample) => {
			const mark = marks.get(sample.id);
			if (failed) return nothing(sample, failed);
			if (typeof mark === "string") return nothing(sample, mark);
			return mark ? [] : nothing(sample, "it finds nothing to read");
		});
	}
	const read = samplesRead(samples, nodes, {
		...scripts,
		...(reader ? { name: reader } : {}),
	});
	return samples.flatMap((sample) => {
		const text = read.get(sample.id);
		if (typeof text !== "string")
			return nothing(sample, text?.leftOut ?? "nothing is read");
		return isEmptyText(text) ? nothing(sample, "an empty output") : [];
	});
}
