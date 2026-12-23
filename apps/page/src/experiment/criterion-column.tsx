// A criterion's column wherever results stand in marks: its name whole at the head, or its number, a mark a row. Its width
// is the name's and how many there are, never what the rows hold: nothing moves as results come in.
import type { OverviewVerdict, RubricCriterion } from "@graph-bench/contracts";
import type { GridColumn } from "../lib/data-grid";
import { CriterionName, identifierWidthOf } from "./criterion-name";
import { besideWordsOf, resultOf } from "./verdict-figures";
import { ResultMark } from "./verdict-parts";

/** What all of them leave at least for how far a version is, said over them. */
const PROGRESS = 240;

/** A head's room around its name, in pixels. */
const AROUND = 12;
/** A number alone at the head. */
const NUMBERED = 40;

/** How wide a head is with its name whole on one line. */
const namedWidthOf = (name: string): number => identifierWidthOf(name) + AROUND;

/** The least the identifiers of these take as heads, each whole on one line: under it, numbers stand instead. */
export const namesLeastOf = (questions: readonly RubricCriterion[]): number =>
	questions.reduce(
		(sum, { name }) => sum + Math.max(NUMBERED, namedWidthOf(name)),
		0,
	);

/** How the heads stand: by name; by number where there is too little room for names; by number with no room kept for how
 * far a version is, where even numbers leave too little (a phone's width: those words wrap over them, D1-8). */
export type CriterionHeads = "named" | "numbered" | "narrow";

/** The least all of them take, numbered, beside the rest. */
export const numbersLeastOf = (questions: readonly RubricCriterion[]): number =>
	questions.length * NUMBERED;

export const criterionColumnsOf = <Row,>(
	questions: readonly RubricCriterion[],
	verdictsIn: (row: Row) => readonly OverviewVerdict[],
	/** The same row against another version it was judged beside, where there is one. */
	besideIn: (
		row: Row,
	) =>
		| { version: string; verdicts: readonly OverviewVerdict[] }
		| undefined = () => undefined,
	heads: CriterionHeads = "named",
): GridColumn<Row>[] => {
	const isNumbered = heads !== "named";
	const share =
		heads === "narrow"
			? NUMBERED
			: Math.ceil(PROGRESS / Math.max(1, questions.length));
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
		// a name is never broken: its column is never narrower than it
		width: Math.max(isNumbered ? NUMBERED : namedWidthOf(question.name), share),
		...(isNumbered ? { givesWay: 1, least: Math.max(32, share) } : {}),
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
