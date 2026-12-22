// What the bench is doing for a project's experiment, one thing at a time: the line that asked waits for it, a second line
// waits its turn, and the same line typed again joins it. Work goes on though its line was cut off; after the bench itself
// ended, the same line starts it again from the records. Only the judge files handed out are stored: a bench started again
// never hands one out again before its judge had its time.
import type { VerbAnswer } from "@graph-bench/contracts";
import type { HandedOut } from "../compare";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";

interface Underway {
	/** What each line under way or waiting asks, by the line. */
	lines: Map<string, Promise<VerbAnswer>>;
	/** The end of the last one: the next starts after it. */
	last: Promise<unknown>;
	/** What is being done now, in words; a rate limit's next try, epoch ms. */
	doing: string;
	nextTry?: number;
	/** How the last line ended, and when, until another starts: a judging agent stays for one that did not end done. */
	ended?: { line: string; exit: VerbAnswer["exit"]; why: string; at: number };
	/** The newest comparison there was when what is under way began: a later one is its own. */
	before: number;
	/** When each judge file was handed out: another lead is not given it meanwhile. */
	handed: HandedOut;
	/** The project's records as last asked through: one closed and opened again (an upgrade) is written through the new. */
	records: Records;
}

/** By project: each checkout has a records object of its own. */
const projects = new Map<string, Underway>();

function underwayIn(records: Records): Underway {
	const { project } = records;
	const held = projects.get(project.recordsFolder);
	if (held) {
		held.records = records;
		return held;
	}
	const made: Underway = {
		lines: new Map(),
		last: Promise.resolve(),
		doing: "",
		before: 0,
		handed: keptHandOuts(records, () => made.records),
		records,
	};
	projects.set(project.recordsFolder, made);
	return made;
}

const HANDED_OUT_KEY = "judge_files_handed_out";

/** The hand-outs, read from the records' meta and written back at each change, to the records open then. */
function keptHandOuts(records: Records, openNow: () => Records): HandedOut {
	const handed: HandedOut = new Map(
		JSON.parse(records.meta.get(HANDED_OUT_KEY) ?? "[]"),
	);
	const keep = () =>
		openNow().meta.set(HANDED_OUT_KEY, JSON.stringify([...handed]));
	const set = handed.set.bind(handed);
	const remove = handed.delete.bind(handed);
	handed.set = (path, handedOut) => {
		set(path, handedOut);
		keep();
		return handed;
	};
	handed.delete = (path) => {
		const had = remove(path);
		keep();
		return had;
	};
	return handed;
}

/** When a judging agent last asked for files (`gbench judge`), epoch ms: kept in the records, every checkout's lines read it. */
const JUDGE_ASKED_KEY = "judge_asked_at";

export const Work = {
	/** A judging agent is there: `gbench judge` asked now, or still waits. */
	judgeAsked(records: Records): void {
		records.meta.set(JUDGE_ASKED_KEY, String(Date.now()));
	},
	/** When a judging agent last asked, epoch ms; 0 when none ever did. */
	judgeAskedAt: (records: Records): number =>
		Number(records.meta.get(JUDGE_ASKED_KEY) ?? 0),
	/** `work` done after what is under way, its answer given to every line that asks the same; `key` tells it from another of the same line. */
	done(
		{ records, holdFor }: Pick<VerbContext<Records>, "records" | "holdFor">,
		line: string,
		work: () => Promise<VerbAnswer>,
		key = "",
	): Promise<VerbAnswer> {
		const now = underwayIn(records);
		const asked = `${line} ${key}`;
		const same = now.lines.get(asked);
		if (same) return same;
		const answer = now.last.then(() => {
			now.ended = undefined;
			now.before = records.comparisons.newest(1)[0]?.n ?? 0;
			return work();
		});
		now.lines.set(asked, answer);
		now.last = answer.then(
			({ exit, text }) => {
				now.ended = {
					line: line.trim(),
					exit,
					why: text.split("\n")[0] as string,
					at: performance.now(),
				};
			},
			() => {},
		);
		const ended = now.last.then(() => {
			now.lines.delete(asked);
			if (!now.lines.size) now.doing = "";
		});
		holdFor?.(ended);
		return answer;
	},
	isUnderway: (records: Records): boolean => underwayIn(records).lines.size > 0,
	/** Says what is being done now; read by the judging agent while it waits. */
	says: (records: Records, doing: string, nextTry?: number) => {
		const now = underwayIn(records);
		now.doing = doing;
		now.nextTry = nextTry;
	},
	nextTry: (records: Records): number | undefined =>
		underwayIn(records).nextTry,
	before: (records: Records): number => underwayIn(records).before,
	doing: (records: Records): string => underwayIn(records).doing,
	ended: (records: Records): Underway["ended"] => underwayIn(records).ended,
	/** As a bench started anew finds the project: nothing under way, no line ended. */
	forget: (records: Records): void => {
		projects.delete(records.project.recordsFolder);
	},
	handed: (records: Records) => underwayIn(records).handed,
};
