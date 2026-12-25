// That a criterion can also be graded, said where none is: whoever has seen "which is better" alone learns there is another
// way. No warning, and nothing is asked of anyone; gone once a criterion is graded or the experiment has ended.
import type { OverviewExperiment } from "@graph-bench/contracts";
import { CopyForAgent } from "./agent-ask";
import { useAskFor } from "./more-cases";
import "./grade-hint.css";

export const isWithoutGrades = ({
	phase,
	questions,
}: Pick<OverviewExperiment, "phase" | "questions">): boolean =>
	phase === "running" &&
	questions.length > 0 &&
	questions.every(({ grader }) => grader !== "single");

export function GradeHint({ experiment }: { experiment: OverviewExperiment }) {
	const askFor = useAskFor(experiment);
	if (!isWithoutGrades(experiment)) return null;
	return (
		<p className="grade-hint" data-component="GradeHint">
			No criterion is graded. Grades from 1 to 5 also show how good each version
			is, and by how much.
			<CopyForAgent
				sentence={askFor(
					"Propose a criterion graded 1 to 5, each grade described, for me to read before you add it to the rubric",
				)}
			/>
		</p>
	);
}
