// A replay as a person reads it through the project's readers, judged or not (F19): its judges' own texts where they read
// it, else read when the page asks, aside from the bench's own work, and kept by the script runner; no command reads it.
import type {
	ReadableText,
	ReadText,
	RubricCriterion,
} from "@graph-bench/contracts";
import type { RecordsReader, SampleRecord } from "../../records/reader";
import { scriptsOf } from "./experiment-scripts";
import {
	EMPTY_SHOWN,
	sampleReadAside,
	samplesReadInForm,
} from "./sample-reading";

/** The questions read alike: through one reader, at the same steps; the output as it is only beside one that is read. */
const readAlike = (criteria: readonly RubricCriterion[]) => {
	const at = ({ nodes }: RubricCriterion) => nodes.join("\n");
	const read = new Set(criteria.filter(({ reader }) => reader).map(at));
	return Map.groupBy(
		criteria.filter(
			(each) =>
				each.reader || (each.grader !== "programmatic" && read.has(at(each))),
		),
		(each) => `${each.reader ?? ""}\n${at(each)}`,
	).values();
};

/** The sample as its judges read it, `judged`, then as the criteria no judge answered would have it read, where one of them names a reader. */
export async function readableReplayOf(
	records: RecordsReader,
	experiment: number,
	criteria: readonly RubricCriterion[],
	sample: SampleRecord | undefined,
	judged: readonly ReadText[] = [],
): Promise<ReadableText[]> {
	if (!sample || sample.failed) return [...judged];
	const scripts = scriptsOf(records, experiment);
	const isJudged = ({ name }: RubricCriterion) =>
		judged.some(({ readings }) => readings.includes(name));
	const ran = (step: string) => sample.nodes.some(({ node }) => node === step);
	const texts: ReadableText[] = [...judged];
	for (const alike of readAlike(criteria)) {
		const [{ reader: name, nodes } = {}] = alike;
		if (!nodes?.some(ran) || alike.some(isJudged)) continue;
		const read = name
			? await sampleReadAside(sample, nodes, { ...scripts, name })
			: samplesReadInForm([sample], nodes, scripts).get(sample.id);
		if (read === undefined) continue;
		const readings = alike.map((each) => each.name);
		texts.push(
			"text" in read
				? {
						...read,
						readings,
						text: read.text.trim() ? read.text : EMPTY_SHOWN,
					}
				: { readings, leftOut: read.leftOut },
		);
	}
	return texts;
}
