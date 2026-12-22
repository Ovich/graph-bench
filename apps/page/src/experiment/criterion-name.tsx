// A criterion by its name, written the same wherever it stands: an identifier, its words joined by hyphens, never broken
// over two lines; where a band has no room for it, its number stands instead. Pointed at, reached by Tab or touched, the whole question and how it is answered. The records keep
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
	pairwise: "Judges pick one of the two",
	"yes or no": "Judges answer yes or no",
	single: "Judges grade 1 to 5",
	programmatic: "Checked by a program",
};

/** `Checked by row-length.mjs · 30`: a project's own program by its file, with the limits it is given. */
export function answeredWordsOf(asked: CriterionAsked): string {
	const program = programOf(asked);
	return program
		? ["Checked by", program.file, program.limits && `· ${program.limits}`]
				.filter(Boolean)
				.join(" ")
		: ANSWERED[asked.grader];
}

export function CriterionName(props: {
	name: string;
	/** None once it is asked no more: the name alone. */
	asked?: CriterionAsked | undefined;
	/** In a row that is itself pressed: the row has the keyboard. */
	isInRow?: boolean;
	/** Its place in the questions in force: said before its name, in its place where there is no room for it, or in its
	 * tooltip alone. */
	n?: number | undefined;
	numberIs?: "before" | "alone" | "told";
}) {
	const { numberIs = "before" } = props;
	const { name, asked, n } = props;
	const shown =
		numberIs === "alone" && n !== undefined ? (
			<span className="criterion-n alone">{n}</span>
		) : (
			<>
				{n !== undefined && numberIs === "before" && (
					<span className="criterion-n">{n}</span>
				)}
				{identifierOf(name)}
			</>
		);
	const asks = asked && questionWordsOf(asked);
	return (
		<span
			className="criterion"
			data-component="CriterionName"
			data-criterion={name}
		>
			{asked ? (
				<Explained
					isInControl={props.isInRow}
					says={
						<span className="criterion-told">
							<code>
								{n !== undefined && `${n} · `}
								{identifierOf(name)}
							</code>
							{asks && <span>{asks}</span>}
							<small>{answeredWordsOf(asked)}</small>
						</span>
					}
				>
					{shown}
				</Explained>
			) : (
				shown
			)}
		</span>
	);
}
