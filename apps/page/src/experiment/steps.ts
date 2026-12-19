// The two steps of an experiment: the one improved, and the one the person finally sees when it is another.
import type { CriterionVerdict, ExperimentState } from "@graph-bench/contracts";

/** `agent/write` → `write`. */
export const stepOf = (name?: string): string | undefined =>
	name?.split("/").at(-1);

export const finalStepOf = ({
	workOn,
	final,
}: Pick<ExperimentState, "workOn" | "final">): string | undefined =>
	final === workOn ? undefined : stepOf(final);

/** Whether a question is asked of what that step gives, and of nothing else. */
export const isAskedAt = (
	step: string | undefined,
	{ nodes }: Pick<CriterionVerdict, "nodes">,
): boolean =>
	step !== undefined && nodes !== "*" && nodes.every((each) => each === step);
