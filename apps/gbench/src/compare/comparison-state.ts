// A comparison as it stands (node-replay §3 compare): its judges' answers read in, its verdicts, the lines that say it.
// `compare`, `show compare:<n>[/<pair>]` and the instance's judge watcher all read it here.
import type {
	CaseInterval,
	ComparisonState,
	CriterionVerdict,
} from "@graph-bench/contracts";
import type {
	ComparisonRecord,
	DrawnPair,
	JudgeFileRecord,
	JudgementRecord,
	Records,
} from "../records";
import { answersIn, answersNameOf } from "./judge-files";
import { verdictsOf } from "./verdicts";

/** The answers its judges wrote since the last read, recorded; how many were new. */
export function judgesRead(
	records: Pick<Records, "comparisons">,
	comparison: ComparisonRecord,
): number {
	return records.comparisons.judged(
		comparison.n,
		comparison.setup.files.flatMap(answersIn),
	);
}

export function comparisonState(
	records: Pick<Records, "comparisons">,
	{ n, setup, at }: ComparisonRecord,
): ComparisonState {
	const judgements = records.comparisons.judgements(n);
	const answered = new Set(
		judgements.map((each) => `${each.from}\n${each.item}`),
	);
	return {
		n,
		address: `compare:${n}`,
		experiment: setup.experiment,
		a: setup.a,
		b: setup.b,
		selfCheck: setup.selfCheck,
		at,
		pairs: setup.pairs.length,
		files: setup.files.map((file) => ({
			path: file.path,
			answers: file.answers,
			reading: file.reading,
			items: file.items.length,
			answered: file.items.filter((item) =>
				answered.has(`${answersNameOf(file)}\n${item.id}`),
			).length,
		})),
		verdicts: verdictsOf(setup, judgements),
		leftOut: setup.leftOut,
		checksFailed: setup.checksFailed,
	};
}

const percent = (share: number) => `${Math.round(share * 100)} %`;
const signed = (value: number, digits: number) =>
	`${value > 0 ? "+" : ""}${value.toFixed(digits)}`;
const boundText = (value: number, digits: number) =>
	Number.isFinite(value) ? signed(value, digits) : "?";
const intervalText = ({ value, low, high }: CaseInterval, digits = 2) =>
	`${signed(value, digits)} [${boundText(low, digits)}, ${boundText(high, digits)}]`;

const DELTAS_SHOWN = 5;

function verdictLines(
	state: ComparisonState,
	verdict: CriterionVerdict,
): string[] {
	const { a, b } = state;
	const nodes = verdict.nodes === "*" ? "every node" : verdict.nodes.join(", ");
	const figures = [
		verdict.winRate &&
			`${b} wins ${percent(verdict.winRate.value)} [${percent(verdict.winRate.low)}, ${percent(verdict.winRate.high)}]`,
		verdict.difference &&
			`${b} − ${a} ${intervalText(verdict.difference)}${verdict.grader === "programmatic" ? " pass rate" : " points"}`,
		verdict.sides &&
			(verdict.grader === "programmatic"
				? `pass ${a} ${percent(verdict.sides.a)}, ${b} ${percent(verdict.sides.b)}`
				: `mean ${a} ${verdict.sides.a.toFixed(2)}, ${b} ${verdict.sides.b.toFixed(2)}`),
	].filter(Boolean);
	const said = [
		`  ${verdict.reading} (${verdict.grader}, ${nodes}): ${state.selfCheck ? "" : `${b} ${verdict.standing}`}`,
		...figures,
		verdict.grader === "programmatic"
			? undefined
			: `${verdict.answered.count}/${verdict.answered.of} answered`,
		verdict.threshold &&
			`threshold ${a} ${verdict.threshold.a}, ${b} ${verdict.threshold.b}`,
		verdict.guardrail && `guardrail ${verdict.guardrail}`,
		verdict.selfCheck &&
			`${verdict.selfCheck.measure} ${verdict.selfCheck.agreement ? `${verdict.selfCheck.agreement.count}/${verdict.selfCheck.agreement.of} ` : ""}${verdict.selfCheck.state}`,
	].filter(Boolean);
	const deltas = verdict.deltas
		.slice(0, DELTAS_SHOWN)
		.map(({ case: of, delta }) => `${of} ${signed(delta, 2)}`);
	return [
		said.join(" · ").replace(": · ", ": "),
		...(deltas.length
			? [
					`    per case, lowest first: ${deltas.join(", ")}${verdict.deltas.length > DELTAS_SHOWN ? ` … ${verdict.deltas.length - DELTAS_SHOWN} more (--json)` : ""}`,
				]
			: []),
	];
}

/** The judge files whose answers are not all in. */
export const filesWaiting = (state: ComparisonState) =>
	state.files.filter((file) => file.answered < file.items);

export function comparisonLines(state: ComparisonState): string[] {
	const waiting = filesWaiting(state);
	return [
		[
			state.address,
			`exp:${state.experiment}`,
			state.selfCheck ? `self-check of ${state.a}` : `${state.a} vs ${state.b}`,
			`${state.pairs} pairs`,
			state.files.length
				? `judges: ${state.files.length - waiting.length} of ${state.files.length} files in`
				: "no judge",
		].join(" · "),
		...state.verdicts.flatMap((verdict) => verdictLines(state, verdict)),
		...state.checksFailed.map((failed) => `  check failed: ${failed}`),
		...(state.leftOut.length
			? [
					`  left out: ${state.leftOut.length} (${[...new Set(state.leftOut.map((each) => each.why))].slice(0, 3).join("; ")})`,
				]
			: []),
		...(waiting.length
			? [
					"judge files waiting, each for a fresh judge (a subagent that wrote neither version) to read whole; it writes its answers beside the file, read as they come:",
					...waiting.map(
						(file) =>
							`  ${file.path}  (${file.answered}/${file.items} answered)`,
					),
				]
			: []),
	];
}

/** The pair's sides these samples are: `a`, `b`, or `a, b` for one output both gave. */
const sampleSide = (samples: readonly string[], pair: DrawnPair) =>
	(["a", "b"] as const)
		.filter((side) => samples.includes(pair[side]))
		.join(", ") || undefined;

/** Which side of the pair a judge's item is: a pairwise item by the side shown first, a single grade by its sample. */
const itemSide = (
	item: JudgeFileRecord["items"][number],
	pair: DrawnPair,
): string | undefined => {
	if (!("pair" in item)) return sampleSide(item.samples, pair);
	return item.pair === pair.id ? `${item.first} shown first` : undefined;
};

function judgementSide(
	each: JudgementRecord,
	pair: DrawnPair,
	itemsOfPair: Map<string, string>,
): string | undefined {
	if (each.from === "settled")
		return each.item === pair.id ? "settled" : undefined;
	if (each.from === "checks") return sampleSide([each.item], pair);
	return itemsOfPair.get(`${each.from}\n${each.item}`);
}

/** One pair whole: its case, its samples, and per reading every answer on it. */
export function pairLines(
	records: Pick<Records, "comparisons">,
	comparison: ComparisonRecord,
	pairId: string,
): string[] | undefined {
	const { setup } = comparison;
	const pair = setup.pairs.find((each) => each.id === pairId);
	if (!pair) return undefined;
	const itemsOfPair = new Map<string, string>();
	for (const file of setup.files)
		for (const item of file.items) {
			const side = itemSide(item, pair);
			if (side) itemsOfPair.set(`${answersNameOf(file)}\n${item.id}`, side);
		}
	const picked = (value: number) =>
		value === 1 ? setup.a : value === 0 ? setup.b : "tie";
	return [
		`compare:${comparison.n}/${pair.id} · case ${pair.case} · ${setup.a} ${pair.a} · ${setup.b} ${pair.b}`,
		...records.comparisons.judgements(comparison.n).flatMap((each) => {
			const side = judgementSide(each, pair, itemsOfPair);
			const value =
				each.from.startsWith("pairwise") || each.from === "settled"
					? picked(each.value)
					: String(each.value);
			return side
				? [
						`  ${each.reading} · ${side}: ${value}${each.why ? ` · ${each.why}` : ""}`,
					]
				: [];
		}),
	];
}
