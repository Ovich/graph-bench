// Each judge file's state, read from what stands beside it: not started, still writing, in, or failed. A file is in
// when every pair (or reply) it holds has a valid answer; one that stopped growing with answers missing or lines that
// do not read is failed, never a silent gap. The instance records picks as files come in (judge-watch.ts).

import { existsSync, readFileSync, statSync } from "node:fs";
import { type ComparisonRecord, isJudged, type PairRecord } from "../records";
import { pairsPicked, picksPathOf } from "./judge-files";
import { answersPathOf, singleGradesRead } from "./single-graders";

/** Why a judge file is failed when the file itself was removed from disk. */
export const JUDGE_FILE_GONE = "its file is gone";

/** A file that has not grown for this long, answers missing, is taken as failed. */
export const QUIET_MS = 90_000;

export type JudgeFileState = "out" | "writing" | "in" | "failed";

export interface JudgeFileStatus {
	/** The judge's file, `judge-3.txt` or `single-no-bs-2.txt`. */
	path: string;
	kind: "picking" | "single";
	state: JudgeFileState;
	/** For a failed one: what is missing or does not read. */
	why?: string;
}

const linesOf = (path: string) =>
	readFileSync(path, "utf8")
		.split("\n")
		.filter((line) => line.trim() !== "");

const unreadable = (lines: readonly string[]) =>
	lines.filter((line) => {
		try {
			JSON.parse(line);
			return false;
		} catch {
			return true;
		}
	}).length;

/** Lines of the format of before (`grades_1`, `grades_2`), written after the records' open rewrote those on disk. */
const ofBefore = (lines: readonly string[]) =>
	lines.filter(
		(line) => line.includes('"grades_1"') && !line.includes('"criteria"'),
	).length;

function stateOf(
	answers: string,
	got: number,
	of: number,
	now: number,
	bad: number,
): Pick<JudgeFileStatus, "state" | "why"> {
	if (!existsSync(answers)) return { state: "out" };
	if (got >= of && bad === 0) return { state: "in" };
	if (now - statSync(answers).mtimeMs < QUIET_MS) return { state: "writing" };
	const said = [
		got < of ? `${got} of ${of} answered` : "",
		bad ? `${bad} ${bad === 1 ? "line does" : "lines do"} not read` : "",
	].filter(Boolean);
	return { state: "failed", why: said.join(", ") };
}

/** The state of every judge file of a comparison: picking judges first, then each criterion's dedicated judges. */
export function judgeFilesStatus(
	record: ComparisonRecord,
	pairs: readonly PairRecord[],
	now = Date.now(),
): JudgeFileStatus[] {
	const { setup } = record;
	const picking = setup.files.map((path, at): JudgeFileStatus => {
		const filed = pairs.filter((pair) => pair.file === at + 1);
		const answers = picksPathOf(path);
		const lines = existsSync(answers) ? linesOf(answers) : [];
		const read = pairsPicked(lines.join("\n"), filed, setup.criteria).filter(
			isJudged,
		).length;
		const old = ofBefore(lines);
		// never a silent gap: a judge still writing the old format is run again on its file
		if (old)
			return {
				path,
				kind: "picking",
				state: "failed",
				why: `${old} ${old === 1 ? "line is" : "lines are"} in the old format (grades_1, grades_2): a pick per criterion is asked`,
			};
		return {
			path,
			kind: "picking",
			...stateOf(answers, read, filed.length, now, unreadable(lines)),
		};
	});
	const owned = (setup.single ?? []).flatMap(({ criterion, files }) => {
		const held = setup.criteria.find((each) => each.name === criterion);
		if (!held) return [];
		return files.map((path): JudgeFileStatus => {
			const answers = answersPathOf(path);
			const lines = existsSync(answers) ? linesOf(answers) : [];
			// A judge's file removed from disk (compare:44 of a live project) is failed, never a read that throws.
			if (!existsSync(path))
				return { path, kind: "single", state: "failed", why: JUDGE_FILE_GONE };
			const asked = new Set(
				readFileSync(path, "utf8").match(/\br-[0-9a-f]{8}\b/g) ?? [],
			).size;
			const got = singleGradesRead(held, [path]).size;
			return {
				path,
				kind: "single",
				...stateOf(answers, got, asked, now, unreadable(lines)),
			};
		});
	});
	return [...picking, ...owned];
}

/** `14 of 25 judges in: 9 picking, 16 single`, a kind with none left out (`6 of 6 judges in: 6 single`); each failed file on its own line. */
export function judgesInLines(status: readonly JudgeFileStatus[]): string[] {
	if (!status.length) return [];
	const isIn = status.filter((each) => each.state === "in").length;
	const picking = status.filter((each) => each.kind === "picking").length;
	const single = status.length - picking;
	const kinds = [
		picking ? `${picking} picking` : "",
		single ? `${single} single` : "",
	].filter(Boolean);
	const parts = single ? `: ${kinds.join(", ")}` : "";
	return [
		`${isIn} of ${status.length} judges in${parts}`,
		...status
			.filter((each) => each.state === "failed")
			.map(
				(each) =>
					`judge file ${each.path} failed: ${each.why}; run its judge again on the same file`,
			),
	];
}

/** Every file in: the verdict can be read. */
export const allIn = (status: readonly JudgeFileStatus[]) =>
	status.every((each) => each.state === "in");
