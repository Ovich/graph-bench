// The person's calibration of the graders, as the page asks the bench (criterion-verdicts#D4): the view of the rubric in
// force, and each label as it is made. The bench keeps the labels and works out every figure.
import type {
	CalibrationCriterion,
	CalibrationLabelAct,
	CalibrationView,
	CriterionAgreement,
} from "@graph-bench/contracts";

const viewPathOf = (experiment: string): string =>
	`/api/experiments/${experiment}/calibration`;

type ViewAnswer = { value: CalibrationView } | { problem: string };

/** Where it stands now; a problem when the bench does not answer or the experiment has no judged rubric. */
export async function readCalibrationView(
	experiment: string,
): Promise<ViewAnswer> {
	try {
		const response = await fetch(viewPathOf(experiment));
		return response.ok
			? { value: (await response.json()) as CalibrationView }
			: { problem: await response.text() };
	} catch {
		return { problem: "the bench does not answer" };
	}
}

/** One label, kept at once; refused when another tab changed it meanwhile. */
export async function sendLabel(
	experiment: string,
	act: Omit<CalibrationLabelAct, "act">,
): Promise<ViewAnswer> {
	try {
		const response = await fetch(viewPathOf(experiment), {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ act: "label", ...act }),
		});
		const said = (await response.json()) as
			| CalibrationView
			| { refused: string };
		return "refused" in said ? { problem: said.refused } : { value: said };
	} catch {
		return { problem: "the bench does not answer" };
	}
}

/** A criterion's grader as the page names it, from what the bench says grades it. */
export const graderWordsOf = (grader: CalibrationCriterion["grader"]): string =>
	`LLM grader · ${grader}`;

/** The rubric's graders counted: `5 LLM-graded · 3 programmatic`; the second part only with checks. */
export const gradersCountOf = (
	view: Pick<CalibrationView, "criteria" | "checks">,
): string =>
	[
		`${view.criteria.length} LLM-graded`,
		...((view.checks ?? []).length
			? [`${(view.checks ?? []).length} programmatic`]
			: []),
	].join(" · ");

/** Whether the grader picked a side at least once: with ties alone, κ tells nothing. */
export const hasGraderPick = ({ confusion }: CriterionAgreement): boolean =>
	Object.values(confusion).some(({ A, B }) => A + B > 0);
