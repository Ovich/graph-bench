// `gbench judge`: what the judging agent runs, again and again: it waits for judge files, hands each out once, and ends by
// itself when nothing is left to judge, or at once when the line it was started for was refused (V5-10b). Nothing is left
// only once the line has finished handing files out, never because the list is empty now (J-1).
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { plural } from "../lib/plural";
import { answerOf } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { givenUpText, isJudgesStop, judgesUnheardWhy } from "./scored";
import { stuckMinutes } from "./stage-stall";
import { Work } from "./work";
import { lackingOf } from "./working";

const JUDGE_LINE = "gbench judge";
/** C3-2-10: files handed out so long with no answer are past the judges' own time: `gbench judge` says why. */
const JUDGES_UNHEARD_MS = 5 * 60_000;

/** Work still to come, read from the records (no line run since the bench started): replays missing, a version unjudged. */
const isWorkLeft = (
	records: Records,
	experiment: ExperimentRecord,
): boolean => {
	const { n, setup } = experiment;
	const compared = new Set(
		records.comparisons.of(n).map(({ setup }) => setup.b),
	);
	return (
		lackingOf(records, experiment, setup.versions, setup.replays) > 0 ||
		setup.versions.some(
			(name) => !records.versions.get(name)?.original && !compared.has(name),
		)
	);
};

/** Whether the line under way, or the last one, handed judge files out: a comparison of its own with one of them handed. */
const isJudgedForLine = (
	records: Records,
	handed: ReturnType<typeof Work.handed>,
): boolean => {
	const before = Work.before(records);
	return records.comparisons
		.newest(COMPARISONS_A_LINE_DRAWS)
		.some(
			({ n, setup }) =>
				n > before && setup.files.some(({ path }) => handed.has(path)),
		);
};
/** The most comparisons one line draws that `isJudgedForLine` reads: one a version and the original's own. */
const COMPARISONS_A_LINE_DRAWS = 50;

/** V5-10: a refusal before the judge came is an earlier line's, never its stop: nothing it would start, run again it is refused again. */
const ownEnded = (
	ended: ReturnType<typeof Work.ended>,
	began: number,
): ReturnType<typeof Work.ended> =>
	ended && ended.exit === EXIT.refused && ended.at < began ? undefined : ended;

/** What a refusal offered next, without the refused line or judge again: `gbench show` when it offered nothing else. */
const refusalNext = ({ line, next }: { line: string; next: string[] }) => {
	const handedOn = next.filter((each) => each !== line && each !== JUDGE_LINE);
	return handedOn.length ? handedOn : ["gbench show"];
};

interface JudgeWaits {
	/** How long one answer is waited for: the judging agent asks again. */
	answerMs: number;
	/** How long nothing may be under way before it ends: the line it was started beside may still be on its way. */
	startMs: number;
	/** How often the records are read again while it waits: half a second unless said. */
	pollMs?: number;
}

export const judgeVerbOf =
	(waits: JudgeWaits = { answerMs: 90_000, startMs: 15_000 }) =>
	async (context: VerbContext<Records>): Promise<VerbAnswer> => {
		const { records } = context;
		const said = (text: string, next: string[], exit: VerbAnswer["exit"]) =>
			answerOf(context, "judge", text, next, exit);
		// J-1: the agent told to stop; one that asks after is in its loop again
		const ends = <Answer>(answer: Answer): Answer => {
			Work.judgeToldToEnd(records);
			return answer;
		};
		const began = performance.now();
		let idleSince = began;
		for (;;) {
			Work.judgeAsked(records);
			const running = records.experiments.running();
			const waiting = running ? Compare.filesToJudge(records, running.n) : [];
			const handed = Work.handed(records);
			const files = Compare.handOut(waiting, handed, Date.now());
			if (files.length) Work.keepHanded(records);
			const given = waiting.filter((path) =>
				Compare.isGivenUp(path, handed, Date.now()),
			);
			if (files.length)
				return {
					...answerOf(
						context,
						"judge",
						[
							`${plural(files.length, "file")} to judge, each by a fresh judge, all at once. Tell each only: Read <file>, whole, and do exactly what it says.`,
							...files.map((file) => `  ${file}`),
							"one that answers with its lines could not write them: save them beside its file, .jsonl for .txt",
							"when they are back, the next line",
						].join("\n"),
						[JUDGE_LINE],
						EXIT.done,
						{ files },
					),
					said: `${plural(files.length, "set")} of answers handed to the judges`,
				};
			const now = performance.now();
			const ended = ownEnded(Work.ended(records), began);
			// V5-1: a line stopped on its judge files, all answered since, is not waited for: the records say what is left
			const isStopOver =
				ended !== undefined && isJudgesStop(ended.why) && !waiting.length;
			// J-1: a line the bench ended under, typed again, hands out more: never nothing left meanwhile
			const cutOff = ended ? undefined : Work.cutOff(records);
			if (Work.isUnderway(records) || waiting.length > given.length)
				idleSince = now;
			// one ended before it began may be an earlier line's: the line it was started beside gets its time
			else if (
				(ended && ended.at >= began) ||
				now - idleSince >= waits.startMs
			) {
				if (given.length)
					return ends(said(givenUpText(given), ["gbench show"], EXIT.failed));
				// V5-10b: the line it waited for was refused: nothing comes from it, so no wait, and its own next, never itself
				if (ended?.exit === EXIT.refused)
					return ends(
						said(
							`nothing left to judge: ${ended.line} was refused: ${ended.why}`,
							refusalNext(ended),
							EXIT.done,
						),
					);
				// T116c: nothing left once nothing is pending and no line runs: the last line ended done, or, with none
				// since the bench started or its judges stop over (V5-1), the records say so (T45); a line paused
				// or failed is waited for
				const isLeft = running !== undefined && isWorkLeft(records, running);
				const isDone =
					ended && !isStopOver
						? ended.exit === EXIT.done
						: !isLeft && cutOff === undefined;
				// D2-11: the person's Activity says it only where this line's files went to the judges
				if (isDone)
					return ends({
						...said("nothing left to judge", ["gbench show"], EXIT.done),
						...(isJudgedForLine(records, handed) ? {} : { unsaid: true }),
					});
			}
			// T116c: a judge started before its line's files waits for them, ending only at its own bound
			if (now - began >= waits.answerMs) {
				// C3-4: a file given up is no judge's any more, whatever runs: said so, never 'still with the judges'
				if (given.length && given.length === waiting.length)
					return ends(said(givenUpText(given), ["gbench show"], EXIT.failed));
				const stuck = waiting.length ? undefined : stuckLineText(records);
				if (stuck) return ends(said(stuck, ["gbench doctor"], EXIT.failed));
				if (waiting.length)
					return said(
						`${plural(waiting.length, "file")} still with the judges${unheardText(records, waiting, handed)}`,
						[JUDGE_LINE],
						EXIT.stillRunning,
					);
				// J-1: exit 3, its agent asks again: the line's next files may still come
				const { text, next } = nextFilesAwaited(
					records,
					ended,
					isStopOver,
					cutOff,
				);
				return said(text, next, EXIT.stillRunning);
			}
			// m3: never a poll past its own bound
			await Bun.sleep(
				Math.max(
					1,
					Math.min(
						waits.pollMs ?? 500,
						waits.answerMs - (performance.now() - began),
					),
				),
			);
		}
	};

/**
 * J-1: `waiting for the line's next files: <what it waits on>`, and `gbench judge` again: at once while the line is at
 * work; once it runs again when it stopped short of done or the bench ended under it (V1-58: that line first).
 */
function nextFilesAwaited(
	records: Records,
	ended: ReturnType<typeof Work.ended>,
	isStopOver: boolean,
	cutOff: string | undefined,
): { text: string; next: string[] } {
	const head = "waiting for the line's next files";
	if (Work.isUnderway(records))
		return {
			text: `${head}: ${Work.doing(records) || "the line is at work"}; run ${JUDGE_LINE} again`,
			next: [JUDGE_LINE],
		};
	const stopped =
		ended && ended.exit !== EXIT.done && !isStopOver ? ended : undefined;
	const line = stopped?.line ?? cutOff;
	const why =
		stopped?.why ??
		(cutOff
			? `${cutOff} was under way when the bench ended`
			: "no line is running");
	return {
		text: `${head}: ${why}; run ${JUDGE_LINE} again once ${line ?? "the experiment's line"} runs`,
		next: line ? [line, JUDGE_LINE] : [JUDGE_LINE],
	};
}

/**
 * C3-4: `nothing to judge: gbench try a has said "v8: starting its server" for 62 min, nothing moving: its server is
 * failing: gbench doctor` once the line under way is stuck; undefined while it moves.
 */
function stuckLineText(records: Records): string | undefined {
	const line = Work.began(records)?.line;
	const minutes = stuckMinutes(
		Work.doingSince(records),
		Work.inFlight(records),
	);
	return line && minutes !== undefined
		? `nothing to judge: ${line} has said "${Work.doing(records)}" for ${minutes} min, nothing moving: its server is failing: gbench doctor; ${JUDGE_LINE} again once ${line} runs`
		: undefined;
}

/** `; no judge answered in 6 min: <why>` once the files waiting were all handed out that long ago; else nothing. */
function unheardText(
	records: Records,
	waiting: readonly string[],
	handed: ReturnType<typeof Work.handed>,
): string {
	const handedAt = waiting.map((path) => handed.get(path)?.at ?? 0);
	if (handedAt.some((at) => !at)) return "";
	const unheardMs = Date.now() - Math.max(...handedAt);
	return unheardMs < JUDGES_UNHEARD_MS
		? ""
		: `; no judge answered in ${Math.floor(unheardMs / 60_000)} min: ${judgesUnheardWhy(records.project.folder)}`;
}
