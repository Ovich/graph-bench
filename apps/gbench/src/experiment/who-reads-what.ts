// Which reader serves which criteria, in one line: several may share one, and a criterion that names none has its judges
// read the whole output, which is said, never refused. A judge given too much for its question shows by the size.
import { basename } from "node:path";
import type { RubricCriterion } from "@graph-bench/contracts";
import type { ComparisonRecord } from "../records";

type Asked = Pick<RubricCriterion, "name" | "reader" | "grader">;

/** `about 8,000 characters`, two figures of it. */
function sizeWords(chars: number): string {
	const unit = 10 ** Math.max(0, String(Math.round(chars)).length - 2);
	return `about ${(Math.round(chars / unit) * unit).toLocaleString("en-US")} characters`;
}

/** What a judge is given of one output on a criterion, on average; none before it was read. */
function sizeOf(
	readTexts: ComparisonRecord["setup"]["readTexts"],
	name: string,
): number | undefined {
	const its = readTexts.filter(({ readings }) => readings.includes(name));
	return its.length
		? its.reduce((sum, { text }) => sum + text.length, 0) / its.length
		: undefined;
}

/** `what judges read: summary for says when, kind (about 800 characters) · the whole output for tone (no reader named)`; none where programs alone answer. */
export function whoReadsWhat(
	criteria: readonly Asked[],
	{
		common,
		readTexts = [],
	}: {
		/** The file's own `read:`, for every criterion that names none. */
		common?: string | undefined;
		readTexts?: ComparisonRecord["setup"]["readTexts"];
	} = {},
): string | undefined {
	const judged = criteria.filter(({ grader }) => grader !== "programmatic");
	if (!judged.length) return undefined;
	const byReader = Map.groupBy(judged, ({ reader }) => reader ?? "");
	return `what judges read: ${[...byReader]
		.map(([reader, its]) => {
			const size = sizeOf(readTexts, its[0]?.name ?? "");
			const inside = [
				...(reader ? [] : ["no reader named"]),
				...(reader && reader === common ? ["the file's own read:"] : []),
				...(size === undefined ? [] : [sizeWords(size)]),
			];
			return `${reader ? basename(reader).replace(/\.\w+$/, "") : "the whole output"} for ${its.map(({ name }) => name).join(", ")}${inside.length ? ` (${inside.join(", ")})` : ""}`;
		})
		.join(" · ")}`;
}
