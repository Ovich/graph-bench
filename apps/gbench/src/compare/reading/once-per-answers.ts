// What is worked out of a comparison and the answers it holds, once for everyone who asks: an experiment's readings ask the
// same of each comparison tens of times. Both are the records' own, kept there until one is written: what was worked out of
// them goes as they go, so none is ever of other answers.
import type {
	ComparisonRecord,
	ComparisonSetup,
	JudgementRecord,
	RecordsReader,
} from "../../records/reader";

type Answers = readonly JudgementRecord[];

/** `workOut` once for these questions and these answers. Shared by everyone who asks: never changed in place. */
export function oncePerAnswers<T>(
	workOut: (setup: ComparisonSetup, answers: Answers) => T,
): (
	records: Pick<RecordsReader, "comparisons">,
	comparison: Pick<ComparisonRecord, "n" | "setup">,
) => T {
	const known = new WeakMap<Answers, WeakMap<ComparisonSetup, { its: T }>>();
	return (records, { n, setup }) => {
		const answers = records.comparisons.judgements(n);
		let ofAnswers = known.get(answers);
		if (!ofAnswers) {
			ofAnswers = new WeakMap();
			known.set(answers, ofAnswers);
		}
		let found = ofAnswers.get(setup);
		if (!found) {
			found = { its: workOut(setup, answers) };
			ofAnswers.set(setup, found);
		}
		return found.its;
	};
}
