// The Calibration screen's address (node-replay#D14): `exp:<n>/calibration`, and one criterion's disagreements at
// `exp:<n>/calibration/disagreements/<criterion>`, the link `gbench calibrate` prints.

export interface CalibrationPlace {
	experiment: number;
	/** A criterion whose disagreements are shown. */
	disagreements?: string;
}

const ADDRESS = /^exp:(\d+)\/calibration(?:\/disagreements\/(.+))?$/;

export const isCalibrationAddress = (address: string): boolean =>
	ADDRESS.test(address);

export function calibrationPlaceOf(
	address: string,
): CalibrationPlace | undefined {
	const [, n, criterion] = ADDRESS.exec(address) ?? [];
	if (!n) return undefined;
	return {
		experiment: Number(n),
		...(criterion ? { disagreements: decodeURIComponent(criterion) } : {}),
	};
}

export const calibrationAddressOf = ({
	experiment,
	disagreements,
}: CalibrationPlace): string =>
	`exp:${experiment}/calibration${disagreements ? `/disagreements/${encodeURIComponent(disagreements)}` : ""}`;
