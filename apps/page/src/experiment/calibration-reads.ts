// The Calibration screen's talk with the bench (node-replay#D14): the view, read at each live seq, and the person's one
// write, a label or the confirm. The bench keeps the labels and works out every figure.
import type { CalibrationAct, CalibrationView } from "@graph-bench/contracts";

export const calibrationPathOf = (experiment: number): string =>
	`/api/experiments/${experiment}/calibration`;

export type CalibrationAnswer =
	| { value: CalibrationView }
	| { problem: string };

/** One label or the confirm, kept at once; refused when another tab changed it meanwhile, or the draw is confirmed. */
export async function sendCalibrationAct(
	experiment: number,
	act: CalibrationAct,
): Promise<CalibrationAnswer> {
	try {
		const response = await fetch(calibrationPathOf(experiment), {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(act),
		});
		const said = (await response.json()) as
			| CalibrationView
			| { refused: string };
		return "refused" in said ? { problem: said.refused } : { value: said };
	} catch {
		return { problem: "the bench does not answer" };
	}
}
