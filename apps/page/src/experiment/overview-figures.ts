// The overview's figures (node-replay T10, the prototype's atlas): a verdict as a mark (▲ better, ▼ worse, = neither), a
// point on its criterion's line and its figure in words; comparisons placed on a time axis, those too close drawn as
// one with their count. Pure: the overview draws them.
import type {
	ExperimentsOverview,
	OverviewComparison,
	OverviewNode,
	OverviewVerdict,
} from "@graph-bench/contracts";

export type VerdictTone = "ok" | "err" | "eq";

/** ▲ better, ▼ worse, = no clear difference, too few cases or not judged yet. */
export function verdictMarkOf(verdict: OverviewVerdict): {
	mark: string;
	tone: VerdictTone;
} {
	if (verdict.standing === "better") return { mark: "▲", tone: "ok" };
	if (verdict.standing === "worse") return { mark: "▼", tone: "err" };
	return { mark: "=", tone: "eq" };
}

/** Where a verdict sits on its line, 0 (worst) to 1 (best), ½ even; undefined before it is judged. */
export function verdictPointOf(verdict: OverviewVerdict): number | undefined {
	if (verdict.winRate) return verdict.winRate.value;
	if (!verdict.difference) return undefined;
	// a grade difference spans −4 to 4, a pass rate's −1 to 1
	const reach = verdict.grader === "programmatic" ? 1 : 4;
	return Math.max(0, Math.min(1, 0.5 + verdict.difference.value / (2 * reach)));
}

/** `57 %` for a win rate, `+0.4` for a grade difference, `+0.25` for a pass rate's; "" before it is judged. */
export function verdictFigureOf(verdict: OverviewVerdict): string {
	if (verdict.winRate) return `${Math.round(verdict.winRate.value * 100)} %`;
	if (!verdict.difference) return "";
	const { value } = verdict.difference;
	const digits = verdict.grader === "programmatic" ? 2 : 1;
	return `${value > 0 ? "+" : ""}${value.toFixed(digits).replace(/^-/, "−")}`;
}

/** The 95 % interval in words, for a chip's title. */
export function verdictRangeOf(verdict: OverviewVerdict): string {
	const interval = verdict.winRate ?? verdict.difference;
	if (!interval) return verdict.standing;
	const scale = verdict.winRate ? 100 : 1;
	const digits = verdict.winRate ? 0 : 1;
	const bound = (value: number) =>
		Number.isFinite(value)
			? (value * scale).toFixed(digits).replace(/^-/, "−")
			: "?";
	// GP1 GUI-7: a clear range with a real minus, never `-0.8–-0.2`
	return `${verdictFigureOf(verdict)} [${bound(interval.low)}, ${bound(interval.high)}] · ${verdict.standing}`;
}

/** A criterion's verdicts over a node's comparisons, oldest first: the line beside its name. */
export interface CriterionLine {
	criterion: string;
	grader: OverviewVerdict["grader"];
	verdicts: OverviewVerdict[];
}

/**
 * A node's criteria, in the order its newest comparison names them, each with its verdicts oldest first; at most `most`.
 * Only those of that comparison's experiment and rubric: figures of two rubrics are no one series.
 */
export function criterionLinesOf(
	node: OverviewNode,
	most = 4,
): CriterionLine[] {
	const newest = node.experiments
		.flatMap((each) => each.comparisons.filter((one) => !one.selfCheck))
		.reduce<OverviewComparison | undefined>(
			(last, each) => (last && last.at > each.at ? last : each),
			undefined,
		);
	const comparisons = node.experiments
		.flatMap((each) =>
			each.comparisons.some(({ n }) => n === newest?.n) ? each.comparisons : [],
		)
		.filter((each) => !each.selfCheck && each.rubric === newest?.rubric)
		.sort((one, other) => one.at.localeCompare(other.at));
	const lines = new Map<string, CriterionLine>();
	for (const comparison of [...comparisons].reverse())
		for (const verdict of comparison.verdicts)
			if (!lines.has(verdict.criterion))
				lines.set(verdict.criterion, {
					criterion: verdict.criterion,
					grader: verdict.grader,
					verdicts: [],
				});
	for (const comparison of comparisons)
		for (const verdict of comparison.verdicts)
			lines.get(verdict.criterion)?.verdicts.push(verdict);
	return [...lines.values()].slice(0, most);
}

/** The polyline's points in a 100 × 26 box: a verdict judged is a point, the first and last at the box's ends. */
export function linePointsOf(verdicts: OverviewVerdict[]): string {
	const points = verdicts.flatMap((each) => {
		const at = verdictPointOf(each);
		return at === undefined ? [] : [at];
	});
	// one point alone is drawn as a level line across the box
	const drawn =
		points.length === 1 ? [points[0] ?? 0.5, points[0] ?? 0.5] : points;
	return drawn
		.map((at, index) => {
			const x = (index * 100) / (drawn.length - 1);
			return `${x.toFixed(0)},${(24 - at * 22).toFixed(1)}`;
		})
		.join(" ");
}

/** The newest verdict of a line that was judged: the figure beside it; the newest of all when none was. */
export const lastJudgedOf = (
	verdicts: OverviewVerdict[],
): OverviewVerdict | undefined =>
	[...verdicts].reverse().find((each) => verdictPointOf(each) !== undefined) ??
	verdicts[verdicts.length - 1];

/** The axis's ends: days, or times of day when it spans one day. */
export function axisEndsOf(span: {
	from: number;
	to: number;
}): [string, string] {
	const sameDay = dayOf(span.from) === dayOf(span.to);
	const end = (at: number) =>
		sameDay ? clockOf(new Date(at).toISOString()) : dayOf(at);
	return [end(span.from), end(span.to)];
}

/** Comparisons this close on the axis (in % of its width) are drawn as one, with their count. */
const CLOSE_PERCENT = 2.5;

export interface AxisDot {
	/** Percent of the axis, 3 to 97. */
	left: number;
	comparisons: OverviewComparison[];
	/** A guardrail breached in one of them. */
	breached: boolean;
}

/** The time the overview's axis spans: its first and last comparison. */
export function axisSpanOf(overview: ExperimentsOverview): {
	from: number;
	to: number;
} {
	const times = overview.nodes.flatMap((node) =>
		node.experiments.flatMap((each) =>
			each.comparisons.map((comparison) => Date.parse(comparison.at)),
		),
	);
	return times.length
		? { from: Math.min(...times), to: Math.max(...times) }
		: { from: 0, to: 0 };
}

/** A node's comparisons on the axis, oldest first, those within `CLOSE_PERCENT` of the one before drawn as one. */
export function axisDotsOf(
	node: OverviewNode,
	span: { from: number; to: number },
): AxisDot[] {
	const comparisons = node.experiments
		.flatMap((each) => each.comparisons)
		.sort((one, other) => one.at.localeCompare(other.at));
	const dots: AxisDot[] = [];
	for (const comparison of comparisons) {
		const left =
			((Date.parse(comparison.at) - span.from) / (span.to - span.from || 1)) *
				94 +
			3;
		const breached = comparison.verdicts.some(
			(each) => each.guardrail === "breached",
		);
		const last = dots[dots.length - 1];
		if (last && left - last.left < CLOSE_PERCENT) {
			last.comparisons.push(comparison);
			last.breached ||= breached;
		} else dots.push({ left, comparisons: [comparison], breached });
	}
	return dots;
}

/** The names the chip columns head over the comparisons of one rubric, from the newest one's LLM-graded criteria. */
export function chipColumnsOf(comparisons: OverviewComparison[]): string[] {
	const newest = [...comparisons]
		.sort((one, other) => other.at.localeCompare(one.at))
		.find((each) => each.verdicts.length);
	return (newest?.verdicts ?? [])
		.filter((each) => each.grader !== "programmatic")
		.map((each) => each.criterion);
}

/** `self-check`, or `v2 vs original` in the order the comparison reads them. */
export const comparedWordsOf = (comparison: OverviewComparison): string =>
	comparison.selfCheck ? "self-check" : `${comparison.b} vs ${comparison.a}`;

/** A day as the axis writes it: `17 Dec`. */
export const dayOf = (at: number | string): string =>
	new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** `14:05`. */
export const clockOf = (at: string): string =>
	new Date(at).toLocaleTimeString("en-GB", {
		hour: "2-digit",
		minute: "2-digit",
	});
