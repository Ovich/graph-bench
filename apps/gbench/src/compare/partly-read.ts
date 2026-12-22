// Answers read partly (T49): a judge that says it did not read its file whole is not counted; the items it answered so
// move out of its file into a smaller one, at half the bytes each time, for a fresh judge. The texts are those the draw
// kept (`readTexts`), so nothing is read again.
import { randomBytes } from "node:crypto";
import type { RubricCriterion } from "@graph-bench/contracts";
import type { ComparisonRecord, JudgeFileRecord, Records } from "../records";
import {
	answersNameOf,
	answersPathOf,
	type CaseShown,
	JUDGE_FILE_MOST_BYTES,
	pairwiseFileOf,
	partlyReadIn,
	singleFileOf,
	writeJudgeFile,
} from "./judge-files";

/** How often an item is handed out smaller before it is left to the judges' own retries. */
const SMALLER_MOST = 3;

type Shown = CaseShown["replies"][number];

/** Each moved item's reply as shown, with its case; undefined when the draw kept no text for it. */
function shownOf(
	setup: ComparisonRecord["setup"],
	file: JudgeFileRecord,
	id: string,
):
	| {
			was: string;
			case: string;
			shown: Shown;
			item: JudgeFileRecord["items"][number];
	  }
	| undefined {
	const textOf = (sample: string) =>
		setup.readTexts.find(
			(each) => each.sample === sample && each.readings.includes(file.reading),
		)?.text;
	if (file.grader === "pairwise") {
		const item = file.items.find((each) => each.id === id);
		const pair = setup.pairs.find((each) => each.id === item?.pair);
		const [a, b] = [pair && textOf(pair.a), pair && textOf(pair.b)];
		if (!item || !pair || a === undefined || b === undefined) return undefined;
		const fresh = { ...item, id: `p-${randomBytes(4).toString("hex")}` };
		const [first, second] = item.first === "a" ? [a, b] : [b, a];
		return {
			was: id,
			case: pair.case,
			item: fresh,
			shown: {
				id: fresh.id,
				lines: [
					["output A", first],
					["output B", second],
				],
			},
		};
	}
	const item = file.items.find((each) => each.id === id);
	const sample = item?.samples[0];
	const text = sample && textOf(sample);
	const pair = setup.pairs.find(
		(each) => each.a === sample || each.b === sample,
	);
	if (!item || text === undefined || !pair) return undefined;
	return {
		was: id,
		case: pair.case,
		item,
		shown: { id, lines: [["output", text]] },
	};
}

/** The file holding `moved` alone, handed out the `round`th time smaller; written to disk. */
function smallerFile(
	question: RubricCriterion,
	file: JudgeFileRecord,
	moved: NonNullable<ReturnType<typeof shownOf>>[],
	round: number,
): JudgeFileRecord {
	const path = file.path.replace(/\.txt$/, `-smaller-${round}.txt`);
	const answers = answersPathOf(path);
	const cases = [...Map.groupBy(moved, (each) => each.case)].map(
		([name, held]): CaseShown => ({
			name,
			replies: held.map((each) => each.shown),
		}),
	);
	writeJudgeFile(
		path,
		file.grader === "pairwise"
			? pairwiseFileOf(question, cases, answers)
			: singleFileOf(question, cases, answers),
		JUDGE_FILE_MOST_BYTES / 2 ** round,
	);
	return {
		...file,
		path,
		answers,
		items: moved.map((each) => each.item),
		smaller: round,
	} as JudgeFileRecord;
}

/**
 * The comparison's items read partly and not answered whole, moved into smaller files, written and recorded, the record
 * given updated; how many moved.
 */
export function handOutSmaller(
	records: Pick<Records, "comparisons">,
	comparison: ComparisonRecord,
): number {
	const { setup, n } = comparison;
	const answered = new Set(
		records.comparisons
			.judgements(n)
			.map((each) => `${each.from}\n${each.item}`),
	);
	let movedCount = 0;
	const files = setup.files.flatMap((file): JudgeFileRecord[] => {
		const round = (file.smaller ?? 0) + 1;
		const question = setup.criteria.find((each) => each.name === file.reading);
		const name = answersNameOf(file);
		const partly =
			round > SMALLER_MOST || !question
				? []
				: partlyReadIn(file).filter((id) => !answered.has(`${name}\n${id}`));
		const moved = partly.flatMap((id) => shownOf(setup, file, id) ?? []);
		if (!question || !moved.length) return [file];
		const wasMoved = new Set(moved.map((each) => each.was));
		movedCount += moved.length;
		const kept = {
			...file,
			items: file.items.filter((each) => !wasMoved.has(each.id)),
		} as JudgeFileRecord;
		return [kept, smallerFile(question, file, moved, round)];
	});
	if (movedCount) {
		records.comparisons.refiled(n, files);
		// the caller's record reads as recorded: it goes on to read the files waiting
		setup.files = files;
	}
	return movedCount;
}
