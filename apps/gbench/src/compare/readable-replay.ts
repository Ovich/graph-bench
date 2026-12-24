// A replay as a person reads it through the project's readers, judged or not (F19): its judges' own texts where they read
// it, else read when the page asks, aside from the bench's own work, and kept by the script runner; no command reads it.
import type {
	ReadableText,
	ReadText,
	RubricCriterion,
} from "@graph-bench/contracts";
import type { Records, SampleRecord } from "../records";
import { scriptsOf } from "./comparison-for";
import { EMPTY_SHOWN, sampleReadAside } from "./sample-reading";

/** The questions read alike: through one reader, at the same steps. */
const readAlike = (criteria: readonly RubricCriterion[]) =>
	Map.groupBy(
		criteria.filter(({ reader }) => reader),
		({ reader, nodes }) => `${reader}\n${nodes.join("\n")}`,
	).values();

/** The sample as its judges read it, `judged`, then through each reader the criteria name that no judge read it through. */
export async function readableReplayOf(
	records: Records,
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
		if (!name || !nodes?.some(ran) || alike.some(isJudged)) continue;
		const read = await sampleReadAside(sample, nodes, { ...scripts, name });
		const readings = alike.map((each) => each.name);
		texts.push(
			typeof read === "string"
				? { readings, text: read.trim() ? read : EMPTY_SHOWN }
				: { readings, leftOut: read.leftOut },
		);
	}
	return texts;
}
