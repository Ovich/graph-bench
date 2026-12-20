// The programs a file's questions are answered through, its checks and its readers, each marked by its bytes: one that was
// changed asks another question, and is asked again of every version.
import { dirname } from "node:path";
import type { ExperimentFile, RubricCriterion } from "@graph-bench/contracts";
import { Compare } from "../compare";
import type { Records, ScriptPlaces } from "../records";

/** Where the scripts named in the experiment's file at `path` are looked for. */
export const scriptPlacesOf = (
	{ project }: Pick<Records, "project">,
	path: string,
): ScriptPlaces => ({
	recordsFolder: project.recordsFolder,
	beside: dirname(path),
});

/** The file as read, each question with its program's mark. */
export function withPrograms(
	read: ExperimentFile,
	places: ScriptPlaces,
): ExperimentFile {
	const marked = (questions: readonly RubricCriterion[]) =>
		questions.map((each) => Compare.withProgram(places, each));
	const { better, mustNotWorsen, atFinal } = read;
	return {
		...read,
		better: marked(better),
		mustNotWorsen: marked(mustNotWorsen),
		...(atFinal
			? {
					atFinal: {
						better: marked(atFinal.better),
						mustNotWorsen: marked(atFinal.mustNotWorsen),
					},
				}
			: {}),
	};
}
