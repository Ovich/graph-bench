// The person's calibration of the graders, as the page asks the bench (criterion-verdicts#D4): the view of the rubric in
// force, and each label as it is made. The bench keeps the labels and works out every figure.
import type {
	CalibrationAct,
	CalibrationLabelAct,
	CalibrationPairs,
	CalibrationRefusal,
	CalibrationView,
	Comparison,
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

// ── the correction of compare:N, until its readers move to the calibration above ──

const pathOf = (n: number): string => `/api/comparisons/${n}/calibration`;

/** A human has begun to judge it and has not finished: what it found is in no answer of the bench. */
export const isCalibrating = ({ calibration }: Comparison): boolean =>
	calibration !== undefined && !calibration.found;

export const leftToCalibrate = ({ calibration }: Comparison): number =>
	calibration ? calibration.judged.of - calibration.judged.count : 0;

/** In place of how it ended, in the list and the pane. */
export function calibrationWords(comparison: Comparison): string {
	const left = leftToCalibrate(comparison);
	// no break between the number and its word
	return left
		? `correcting · ${left}\u00a0left`
		: "all picked: finish to see the result";
}

/** The pairs opened on this page, by comparison: whoever saw how one ended is not asked about it. */
const SEEN = "gbench:pairs-seen:";
const seenOf = (n: number): number[] =>
	JSON.parse(sessionStorage.getItem(`${SEEN}${n}`) ?? "[]") as number[];
export function sawPair(n: number, pair: number): void {
	const seen = seenOf(n);
	if (!seen.includes(pair))
		sessionStorage.setItem(`${SEEN}${n}`, JSON.stringify([...seen, pair]));
}

/** The reasons written and not yet sent with a pick: kept while the page is left, and gone with the judging. */
const WHYS = "gbench:calibration-whys:";
export const whysOf = (n: number): Record<string, string> =>
	JSON.parse(sessionStorage.getItem(`${WHYS}${n}`) ?? "{}");
export const keepWhys = (n: number, whys: Record<string, string>) =>
	sessionStorage.setItem(`${WHYS}${n}`, JSON.stringify(whys));

type Answer<T> = { value: T } | { problem: string; now?: CalibrationPairs };

async function act<T>(n: number, body: CalibrationAct): Promise<Answer<T>> {
	try {
		const response = await fetch(pathOf(n), {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		});
		const said = (await response.json()) as T | CalibrationRefusal;
		const { refused, now } = said as CalibrationRefusal;
		return response.ok ? { value: said as T } : { problem: refused, now };
	} catch {
		return { problem: "the bench does not answer" };
	}
}

/** Begins, or goes on: the same pairs then, with the picks so far. */
export const startCalibration = (n: number) =>
	act<CalibrationPairs>(n, { act: "start", opened: seenOf(n) });
export const sendPick = (
	n: number,
	pick: Omit<Extract<CalibrationAct, { act: "pick" }>, "act">,
) => act<{ left: number }>(n, { act: "pick", ...pick });
export function endCalibration(n: number, how: "finish" | "giveUp") {
	keepWhys(n, {});
	return act<{ left: number }>(n, { act: how });
}
/** The judging as the bench has it now; undefined once it is finished or given up, here or in another tab. */
export async function readCalibration(
	n: number,
): Promise<CalibrationPairs | undefined> {
	const response = await fetch(pathOf(n));
	return response.ok
		? ((await response.json()) as CalibrationPairs)
		: undefined;
}
