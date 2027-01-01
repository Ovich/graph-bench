// A question tried on outputs there are already, free: whether its reader or its check gives anything on them. One that gives
// nothing would leave out every sample, and say so only once the replays are paid for.
import type { RubricCriterion } from "@graph-bench/contracts";
import type { SampleRecord } from "../records";
import { marksOf } from "./checks";
import { JUDGE_FILE_MOST_BYTES, shownBytesOf } from "./judge-files";
import type { Scripts } from "./reading/experiment-scripts";
import { isEmptyText, samplesRead } from "./reading/sample-reading";

/** An output a question can do nothing with: its case, and why. */
export interface GivesNothing {
	case: string;
	why: string;
}

/** The outputs on which a question has nothing to ask of: what its judges would read, or what its check says. */
export function givesOn(
	{ nodes, check, reader }: RubricCriterion,
	samples: readonly SampleRecord[],
	scripts: Scripts & { references?: Record<string, unknown> },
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

/**
 * T49: about how much of an output of these samples its judges read, `~12 kB`, and through which reader: an amount, never
 * a word on whether it is right; over half a hand-out file (a pair would be split into parts), with the `read:` to name.
 * Undefined for a check, or nothing read.
 */
export function readSizeText(
	{ name, nodes, check, reader }: RubricCriterion,
	samples: readonly SampleRecord[],
	scripts: Scripts,
): string | undefined {
	if (check) return undefined;
	const bytes = [
		...samplesRead(samples, nodes, {
			...scripts,
			...(reader ? { name: reader } : {}),
		}).values(),
	].flatMap((text) => (typeof text === "string" ? [shownBytesOf(text)] : []));
	if (!bytes.length) return undefined;
	const mean = bytes.reduce((sum, each) => sum + each, 0) / bytes.length;
	const size = `~${Math.max(1, Math.round(mean / 1000))} kB`;
	// C3-2-9: over it, the size says what it means for the judges, who read a pair of outputs in one file
	return 2 * mean > JUDGE_FILE_MOST_BYTES
		? `"${name}": each output is ${size} as recorded, too large for a judge to read two of them whole: name a read: for this criterion`
		: `"${name}": its judges read ${size} of each output, ${reader ? `through ${reader}` : "no reader of its own"}`;
}
