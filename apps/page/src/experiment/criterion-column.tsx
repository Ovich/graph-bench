// A criterion's column wherever results stand in marks: its name at the head, a mark a row. Its width is the name's and how
// many there are, never what the rows hold: nothing moves as results come in.
import type { OverviewVerdict, RubricCriterion } from "@graph-bench/contracts";
import type { GridColumn } from "../lib/data-grid";
import { CriterionName } from "./criterion-name";
import { besideWordsOf, resultOf } from "./verdict-figures";
import { ResultMark } from "./verdict-parts";

/** How wide one is, and what all of them leave at least for how far a version is, said over them. */
const WIDE = 76;
const PROGRESS = 180;

export const criterionColumnsOf = <Row,>(
	questions: readonly RubricCriterion[],
	verdictsIn: (row: Row) => readonly OverviewVerdict[],
	/** The same row against the version it was built on, where there is one. */
	besideIn: (
		row: Row,
	) =>
		| { version: string; verdicts: readonly OverviewVerdict[] }
		| undefined = () => undefined,
): GridColumn<Row>[] => {
	const share = Math.ceil(PROGRESS / Math.max(1, questions.length));
	return questions.map((question) => ({
		key: `on ${question.name}`,
		head: <CriterionName name={question.name} asked={question} />,
		holds: "mark",
		width: Math.max(WIDE, share),
		givesWay: 1,
		least: Math.max(40, share),
		cell: (row) => {
			const on = ({ reading }: OverviewVerdict) => reading === question.name;
			const verdict = verdictsIn(row).find(on);
			const beside = besideIn(row);
			const than = beside?.verdicts.find(on);
			return (
				<ResultMark
					verdict={verdict}
					beside={
						verdict && than && beside
							? besideWordsOf(
									resultOf(verdict).word,
									resultOf(than).word,
									beside.version,
								)
							: undefined
					}
				/>
			);
		},
	}));
};
