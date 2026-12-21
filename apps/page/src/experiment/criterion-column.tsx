// A criterion's column wherever results stand in marks: its name at the head, a mark a row. Its width is the name's and how
// many there are, never what the rows hold: nothing moves as results come in.
import type { OverviewVerdict, RubricCriterion } from "@graph-bench/contracts";
import type { GridColumn } from "../lib/data-grid";
import { headLeast } from "../lib/data-grid/fitted";
import { CriterionName, identifierOf } from "./criterion-name";
import { besideWordsOf, resultOf } from "./verdict-figures";
import { ResultMark } from "./verdict-parts";

/** How wide one is, and what all of them leave at least for how far a version is, said over them. */
const WIDE = 76;
const PROGRESS = 180;

/** A character of the names' type, and a head's room around its words, in pixels. */
const CHARACTER = 7.3;
const AROUND = 12;
/** A number alone at the head. */
const NUMBERED = 40;

/** The least the identifiers of these take as heads, each over three lines at most: under it, numbers stand instead. */
export const namesLeastOf = (questions: readonly RubricCriterion[]): number =>
	questions.reduce(
		(sum, { name }) =>
			sum +
			Math.max(
				NUMBERED,
				headLeast(identifierOf(name), (words) => words.length * CHARACTER, 3) +
					AROUND,
			),
		0,
	);

export const criterionColumnsOf = <Row,>(
	questions: readonly RubricCriterion[],
	verdictsIn: (row: Row) => readonly OverviewVerdict[],
	/** The same row against the version it was built on, where there is one. */
	besideIn: (
		row: Row,
	) =>
		| { version: string; verdicts: readonly OverviewVerdict[] }
		| undefined = () => undefined,
	/** Too little room for their names: their numbers stand at their heads. */
	isNumbered = false,
): GridColumn<Row>[] => {
	const share = Math.ceil(PROGRESS / Math.max(1, questions.length));
	return questions.map((question, at) => ({
		key: `on ${question.name}`,
		head: (
			<CriterionName
				name={question.name}
				asked={question}
				n={at + 1}
				numberIs={isNumbered ? "alone" : "told"}
			/>
		),
		holds: "mark",
		width: isNumbered ? Math.max(NUMBERED, share) : Math.max(WIDE, share),
		givesWay: 1,
		least: Math.max(isNumbered ? 32 : 40, share),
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
