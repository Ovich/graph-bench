// A judge's answers as the records name them: the file each came from, and whether a judge gave it.
import { basename } from "node:path";
import {
	DRAWN_ANSWER_SOURCES,
	type JudgementRecord,
} from "../../records/reader";

/** How a judgement names the answers file it came from. */
export const answersNameOf = (file: { answers: string }): string =>
	basename(file.answers);

/** An answer a judge wrote, never one a check, or the draw itself, gave. */
export const isByJudge = ({ from }: Pick<JudgementRecord, "from">): boolean =>
	!(DRAWN_ANSWER_SOURCES as readonly string[]).includes(from);
