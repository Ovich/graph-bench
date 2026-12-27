// A criterion by its name, written the same wherever it stands: an identifier, its words joined by hyphens, never broken
// over two lines; over the cases' narrow columns its number stands for it. Pointed at, reached by Tab or touched, the whole question, how it is answered and what each grade means. The records keep
// the name as the experiment's file has it.
import {
	type CriterionAsked,
	type CriterionGrader,
	programOf,
	questionWordsOf,
} from "@graph-bench/contracts";
import { Explained } from "../lib/explained";
import "./criterion-name.css";

/** `keeps to the facts` as `keeps-to-the-facts`. */
export const identifierOf = (name: string): string =>
	name.trim().replace(/\s+/g, "-");

/** A character of an identifier's type (12 px mono), in pixels. */
const CHARACTER = 7.3;

/** How wide an identifier stands on its one line. */
export const identifierWidthOf = (name: string): number =>
	Math.ceil(identifierOf(name).length * CHARACTER);

const ANSWERED: Record<CriterionGrader, string> = {
	pairwise: "Judges compare two replays",
	"yes or no": "Judges answer yes or no",
	single: "Judges grade 1 to 5",
	programmatic: "Checked by a script",
};

/** `Checked by row-length.mjs · 30`: a project's own program by its file, with the limits it is given; judges, by the reader they read through. */
export function answeredWordsOf(asked: CriterionAsked): string {
	const program = programOf(asked);
	return program
		? ["Checked by", program.file, program.limits && `· ${program.limits}`]
				.filter(Boolean)
				.join(" ")
		: [
				ANSWERED[asked.grader],
				asked.reader && `reading what ${asked.reader.split("/").at(-1)} gives`,
			]
				.filter(Boolean)
				.join(", ");
}

/** Who answers it, in a word: how, `answeredWordsOf` says (runs-cases-waves#D39). */
export const answeredByOf = ({
	grader,
}: Pick<CriterionAsked, "grader">): "judge" | "check" =>
	grader === "programmatic" ? "check" : "judge";

/** A criterion's number before its name, wherever all of them are listed. */
export const CriterionNumber = ({ n }: { n: number | undefined }) =>
	n === undefined ? null : <span className="criterion-n">{n}</span>;

/** What its tip holds. */
export function CriterionTold(props: { name: string; asked: CriterionAsked }) {
	const { name, asked } = props;
	const asks = questionWordsOf(asked);
	return (
		<span className="criterion-told">
			<code>{identifierOf(name)}</code>
			{asks && <span>{asks}</span>}
			<small>{answeredWordsOf(asked)}</small>
			{asked.scale && (
				<ol className="criterion-scale">
					{asked.scale.map((means) => (
						<li key={means}>{means}</li>
					))}
				</ol>
			)}
		</span>
	);
}

export function CriterionName(props: {
	name: string;
	/** None once it is asked no more: the name alone. */
	asked?: CriterionAsked | undefined;
	/** In a row that is itself pressed: the row has the keyboard. */
	isInRow?: boolean;
	/** Its number in the results, said in place of its name over a narrow column. */
	inPlace?: number | undefined;
}) {
	const { name, asked } = props;
	const shown = props.inPlace ?? identifierOf(name);
	return (
		<span
			className="criterion"
			data-component="CriterionName"
			data-criterion={name}
		>
			{asked ? (
				<Explained
					isInControl={props.isInRow}
					isWide={asked.scale !== undefined}
					{...(props.inPlace ? { label: identifierOf(name) } : {})}
					says={<CriterionTold name={name} asked={asked} />}
				>
					{shown}
				</Explained>
			) : (
				shown
			)}
		</span>
	);
}
