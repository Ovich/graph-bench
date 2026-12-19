// A version scored: the comparisons its verdict rests on drawn, then their judges waited for. It ends without them when
// nobody takes the files, or no answer comes any more; the same line goes on from there.
import { EXIT } from "@graph-bench/contracts";
import { type CaseSet, Compare, type JudgedExperiment } from "../compare";
import { plural } from "../lib/plural";
import type { ComparisonRecord, Records } from "../records";
import { Stopped } from "./replays";
import { CONVERSATIONS_LEAST } from "./split";
import { Work } from "./work";

export interface JudgesWait {
	pollMs: number;
	/** Nobody took a file for so long: no judging agent is there. */
	takenMs: number;
	/** No answer came for so long. */
	answerMs: number;
}

const JUDGES_WAIT: JudgesWait = {
	pollMs: 1_000,
	takenMs: 5 * 60_000,
	answerMs: 25 * 60_000,
};

export interface Compared {
	a: string;
	b: string;
	set?: CaseSet;
}

/** The comparisons asked, drawn as the samples are now and judged whole. */
export async function scored(
	records: Records,
	experiment: JudgedExperiment,
	asked: readonly Compared[],
	againLine: string,
	wait?: JudgesWait,
): Promise<ComparisonRecord[]> {
	const drawn = asked.map((each) => {
		const record = Compare.drawn({ records }, experiment, each);
		refuseUnreadable(record);
		refuseTooFew(record);
		return record;
	});
	return await judged(records, drawn, againLine, wait);
}

/** Comparisons drawn already, once their judges were all heard. */
export async function judged(
	records: Records,
	drawn: ComparisonRecord[],
	againLine: string,
	wait: JudgesWait = JUDGES_WAIT,
): Promise<ComparisonRecord[]> {
	const name = drawn.at(-1)?.setup.b;
	let left = Number.POSITIVE_INFINITY;
	let movedAt = performance.now();
	for (;;) {
		const files = drawn.flatMap((record) =>
			Compare.waitingFiles(records, record),
		);
		if (!files.length) return drawn;
		const answersLeft = files.reduce((sum, each) => sum + each.left, 0);
		if (answersLeft < left) {
			left = answersLeft;
			movedAt = performance.now();
		}
		Work.says(records, `${name}: ${plural(files.length, "file")} to judge`);
		const isTaken = files.some(({ path }) => Work.handed(records).has(path));
		const quiet = performance.now() - movedAt;
		if (quiet > (isTaken ? wait.answerMs : wait.takenMs))
			throw new Stopped(
				isTaken
					? `${plural(files.length, "file")} taken and not answered for ${Math.round(wait.answerMs / 60_000)} minutes; start the judging agent again, and the same line`
					: `${plural(files.length, "file")} to judge and nobody took them in ${Math.round(wait.takenMs / 60_000)} minutes: start the judging agent (gbench judge) beside the same line`,
				[againLine],
				EXIT.stillRunning,
			);
		await Bun.sleep(wait.pollMs);
	}
}

/** Half the outputs give the judges nothing to read: that is the reader's or the step's fault, no verdict. */
function refuseUnreadable({ setup }: ComparisonRecord): void {
	const { pairs, leftOut } = setup;
	const out = new Set(leftOut.map((each) => each.sample));
	const lost = pairs.filter((pair) => out.has(pair.a) || out.has(pair.b));
	if (!pairs.length || lost.length * 2 < pairs.length) return;
	throw new Stopped(
		`${lost.length} of ${pairs.length} pairs of ${setup.a} and ${setup.b} give a judge nothing to read: ${[...new Set(leftOut.map((each) => each.why))].slice(0, 2).join("; ")}`,
		[],
		EXIT.failed,
	);
}

/** Too few conversations were left on both sides for any result: failed, missing or with nothing to read. */
function refuseTooFew({ setup }: ComparisonRecord): void {
	const { pairs, threads = {}, selfCheck } = setup;
	const left = new Set(pairs.map((pair) => threads[pair.case] ?? pair.case));
	if (selfCheck || left.size >= CONVERSATIONS_LEAST) return;
	throw new Stopped(
		`${plural(left.size, "conversation")} left to compare on, a result needs ${CONVERSATIONS_LEAST}`,
		[],
		EXIT.failed,
	);
}
