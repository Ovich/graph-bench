// A version's round as a plan would run it, said before anything is spent (sequential-testing §2.3, §3.2): the waves
// `start` fixes once, what the quick look and the waves after it send, whether better can be reached at this bar, and the
// confirmations the conversations held back still allow.
import {
	confirmationsLeftWordsOf,
	type ExperimentFile,
	leastCasesAt,
	replayUnitsWordsOf,
	roundPlanWordsOf,
	roundSendsWordsOf,
	tuningConfidence,
	unreachableAtBarWordsOf,
} from "@graph-bench/contracts";
import { tagValueOf } from "../cases";
import { Compare } from "../compare";
import type { CaseRecord, Records } from "../records";
import { questionsOf } from "./final-step";
import type { Plan } from "./plan";
import {
	type WaveConversation,
	wavePlanOf,
	waveReplaysOf,
	workedConversationsOf,
} from "./waves";

/** The wave plan (seqtest §2.3), by the balance key's values when the pool's cases carry them, and the conversations it is of. */
export function wavesAtStart(
	records: Records,
	read: ExperimentFile,
	cases: readonly CaseRecord[],
	tuning: readonly string[],
) {
	const { balance } = read.cases;
	const tagsOf = new Map(
		balance && !read.workOn.step
			? records
					.poolOf(read.workOn.graph)
					.map((entry) => [entry.case, tagValueOf(entry.tags, balance)])
			: [],
	);
	const conversations = workedConversationsOf(cases, tuning, ({ sourceRun }) =>
		tagsOf.get(sourceRun),
	);
	return {
		plan: wavePlanOf(conversations, { isBalanced: tagsOf.size > 0 }),
		conversations,
	};
}

/** The dry run's round lines, each indented as the plan's: better out of reach first, where it is. */
export function roundPlanLines(
	{ read, split, replayCost, looksTaken }: Plan,
	waves: ReturnType<typeof wavesAtStart>,
	replays: number,
	/** The chances a version had to read better there already: the next one is read at a stricter bar. */
	tried: number,
): string[] {
	const questions = questionsOf(read);
	const canWin = questions.some(({ guardrail }) => !guardrail);
	const least = leastCasesAt(tuningConfidence(split.heldBack > 0, tried + 1));
	const [quickLook = 0, ...later] = waveReplaysOf(
		waves.plan,
		waves.conversations as WaveConversation[],
		replays,
	);
	const replayDollars = split.tuning.length
		? replayCost / split.tuning.length
		: 0;
	const sends = (count: number) => ({
		replays: count,
		judgments: Compare.judgmentsFor(questions, count),
		dollars: count * replayDollars,
	});
	return [
		...(canWin && split.workedOn < least
			? [unreachableAtBarWordsOf(split.workedOn)]
			: []),
		roundPlanWordsOf(waves.plan.conversations.map((wave) => wave.length)),
		replayUnitsWordsOf(replays),
		roundSendsWordsOf({
			quickLook: sends(quickLook),
			waves: sends(later.reduce((sum, each) => sum + each, 0)),
		}),
		confirmationsLeftWordsOf(
			split.heldBack
				? Compare.confirmationsLeftOf(split.heldBack, looksTaken)
				: undefined,
		),
	].map((each) => `  ${each}`);
}
