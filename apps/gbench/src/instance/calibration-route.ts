// The page's one write besides Record (node-replay#D14): the person's labels on the Calibration screen.
// `GET /api/experiments/:n/calibration` reads where the calibration stands; `POST` gives one label or the confirm.
import type { CalibrationAct } from "@graph-bench/contracts";
import { calibrationActed, calibrationView } from "../compare";
import { Experiment } from "../experiment";
import type { Records } from "../records";

const experimentOf = (records: Records, n: string | undefined) => {
	const record = records.experiments.get(Number(n));
	return record && Experiment.calibrated(record);
};

export function calibrationResponse(
	records: Records,
	n: string | undefined,
): Response {
	const experiment = experimentOf(records, n);
	return experiment?.rubric
		? Response.json(calibrationView(records, experiment))
		: new Response(`no experiment ${n} with a rubric`, { status: 404 });
}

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
