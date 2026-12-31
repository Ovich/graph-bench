// Answers read partly (T49): a judge that says it did not read its file whole is not counted; the items it answered so
// move out of its file into a smaller one, at half the bytes each time, for a fresh judge. The texts are those the draw
// kept (`readTexts`), so nothing is read again.

import { randomBytes } from "node:crypto";
import type { RubricCriterion } from "@graph-bench/contracts";
import type { ComparisonRecord, JudgeFileRecord, Records } from "../records";
import { shownLinesOf } from "./hand-outs";
import {
	answersPathOf,
	type CaseShown,
	JUDGE_FILE_MOST_BYTES,
	pairwiseFileOf,
	partlyReadIn,
	singleFileOf,
	writeJudgeFile,
} from "./judge-files";
import { pairsRead } from "./reading/drawn-pairs";
import { answersNameOf } from "./reading/judges-answers";

/** How often an item is handed out smaller before it is left to the judges' own retries. */
const SMALLER_MOST = 3;

type Shown = CaseShown["replies"][number];

/** Each moved item's reply as shown, with its case; undefined when the draw kept no text for it. */
function shownOf(
	setup: ComparisonRecord["setup"],
	question: RubricCriterion,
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
	// the pair's store read goes with it, as at the draw (T97 #6)
	const readOf = (pair: string): [string, string][] => {
		const read =
			!question.reader &&
			setup.storeReads?.find((each) => each.pair === pair)?.text;
		return read ? [["store read", read]] : [];
	};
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
				lines: shownLinesOf(readOf(pair.id), [first, second]),
			},
		};
	}
	const item = file.items.find((each) => each.id === id);
	const sample = item?.samples[0];
	const text = sample && textOf(sample);
	const pair = pairsRead(setup).find(
		(each) => each.a === sample || each.b === sample,
	);
	if (!item || text === undefined || !pair) return undefined;
	return {
		was: id,
		case: pair.case,
		item,
		shown: { id, lines: shownLinesOf(readOf(pair.id), [text]) },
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

/** The case an item of a file is on: its pair's, or its first sample's. */
const caseOf = (
	setup: ComparisonRecord["setup"],
	item: JudgeFileRecord["items"][number],
): string =>
	pairsRead(setup).find((pair) =>
		"pair" in item
			? pair.id === item.pair
			: item.samples.includes(pair.a) || item.samples.includes(pair.b),
	)?.case ?? "";

/**
 * The comparison's items read partly and not answered whole, moved into smaller files, written and recorded, the record
 * given updated; after the last round, never counted and said (`unreadWhole`). How many moved.
 */
export function handOutSmaller(
	records: Pick<Records, "comparisons">,
	comparison: ComparisonRecord,
): number {
	const { n } = comparison;
	const { setup } = records.comparisons.drawn(n) ?? comparison;
	const answered = new Set(
		records.comparisons
			.judgements(n)
			.map((each) => `${each.from}\n${each.item}`),
	);
	const unreadWhole = [...(setup.unreadWhole ?? [])];
	let movedCount = 0;
	const files = setup.files.flatMap((file): JudgeFileRecord[] => {
		const question = setup.criteria.find((each) => each.name === file.reading);
		const name = answersNameOf(file);
		const partly = new Set(
			partlyReadIn(file).filter((id) => !answered.has(`${name}\n${id}`)),
		);
		if (!question || !partly.size) return [file];
		const kept = {
			...file,
			items: file.items.filter((each) => !partly.has(each.id)),
		} as JudgeFileRecord;
		const round = (file.smaller ?? 0) + 1;
		movedCount += partly.size;
		if (round > SMALLER_MOST) {
			for (const item of file.items)
				if (partly.has(item.id))
					unreadWhole.push({
						reading: file.reading,
						case: caseOf(setup, item),
						item: item.id,
					});
			return [kept];
		}
		const moved = [...partly].flatMap(
			(id) => shownOf(setup, question, file, id) ?? [],
		);
		return [kept, smallerFile(question, file, moved, round)];
	});
	if (movedCount) {
		const refiled = {
			...setup,
			files,
			...(unreadWhole.length ? { unreadWhole } : {}),
		};
		records.comparisons.refiled(n, refiled);
		// the caller's record reads as recorded: it goes on to read the files waiting
		comparison.setup = records.comparisons.get(n)?.setup ?? comparison.setup;
	}
	return movedCount;
}
