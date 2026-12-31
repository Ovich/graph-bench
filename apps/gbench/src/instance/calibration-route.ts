// The page's one write besides Record (node-replay#D14): the person's labels on the Calibration screen.
// `POST /api/experiments/:n/calibration` gives one label or the confirm; its GET is a read (`reading/experiment-detail.ts`).
import type { CalibrationAct } from "@graph-bench/contracts";
import { calibrationActed } from "../compare";
import { Experiment } from "../experiment";
import type { Records } from "../records";

const experimentOf = (records: Records, n: string | undefined) => {
	const record = records.experiments.get(Number(n));
	return record && Experiment.calibrated(record);
};

export async function calibrationActedResponse(
	records: Records,
	n: string | undefined,
	request: Request,
): Promise<Response> {
	const experiment = experimentOf(records, n);
	if (!experiment?.rubric)
		return Response.json(
			{ refused: `no experiment ${n} with a rubric` },
			{ status: 404 },
		);
	let act: CalibrationAct;
	try {
		act = (await request.json()) as CalibrationAct;
	} catch {
		return Response.json({ refused: "not JSON" }, { status: 400 });
	}
	const answer = calibrationActed(records, experiment, act);
	return Response.json(answer, { status: "refused" in answer ? 409 : 200 });
}
