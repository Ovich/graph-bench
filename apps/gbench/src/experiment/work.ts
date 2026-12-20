// What the bench is doing for a project's experiment, one thing at a time: the line that asked waits for it, a second line
// waits its turn, and the same line typed again joins it. Work goes on though its line was cut off; after the bench itself
// ended, the same line starts it again from the records. Nothing of it is stored.
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import type { HandedOut } from "../compare";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";

interface Underway {
	/** What each line under way or waiting asks, by the line. */
	lines: Map<string, Promise<VerbAnswer>>;
	/** The end of the last one: the next starts after it. */
	last: Promise<unknown>;
	/** What is being done now, in words. */
	doing: string;
	/** The refusal the last line ended with, and when, until another starts. */
	refusal?: { why: string; at: number };
	/** The newest comparison there was when what is under way began: a later one is its own. */
	before: number;
	/** When each judge file was handed out: another lead is not given it meanwhile. */
	handed: HandedOut;
}

/** By project: each checkout has a records object of its own. */
const projects = new Map<string, Underway>();

function underwayIn({ project }: Records): Underway {
	const held = projects.get(project.recordsFolder);
	if (held) return held;
	const made: Underway = {
		lines: new Map(),
		last: Promise.resolve(),
		doing: "",
		before: 0,
		handed: new Map(),
	};
	projects.set(project.recordsFolder, made);
	return made;
}

export const Work = {
	/** `work` done after what is under way, its answer given to every line that asks the same. */
	done(
		{ records, holdFor }: Pick<VerbContext<Records>, "records" | "holdFor">,
		line: string,
		work: () => Promise<VerbAnswer>,
	): Promise<VerbAnswer> {
		const now = underwayIn(records);
		const same = now.lines.get(line);
		if (same) return same;
		const answer = now.last.then(() => {
			now.refusal = undefined;
			now.before = records.comparisons.newest(1)[0]?.n ?? 0;
			return work();
		});
		now.lines.set(line, answer);
		now.last = answer.then(
			({ exit, text }) => {
				if (exit === EXIT.refused)
					now.refusal = {
						why: text.split("\n")[0] as string,
						at: performance.now(),
					};
			},
			() => {},
		);
		const ended = now.last.then(() => {
			now.lines.delete(line);
			if (!now.lines.size) now.doing = "";
		});
		holdFor?.(ended);
		return answer;
	},
	isUnderway: (records: Records): boolean => underwayIn(records).lines.size > 0,
	/** Says what is being done now; read by the judging agent while it waits. */
	says: (records: Records, doing: string) => {
		underwayIn(records).doing = doing;
	},
	before: (records: Records): number => underwayIn(records).before,
	doing: (records: Records): string => underwayIn(records).doing,
	refusal: (records: Records): Underway["refusal"] =>
		underwayIn(records).refusal,
	handed: (records: Records) => underwayIn(records).handed,
};
