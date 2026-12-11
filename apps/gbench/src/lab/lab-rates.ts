// `gbench rates --tag <t> [--by <grader>] [--bar <0..1>]` (lab-tags#1256 §4.4): counts only, one row per tagged lab and
// grader over its current variant's tries, every round; a bar marks the rows under it and exits 1. The bench never grades.
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import { currentVariantOf, taggedLabs } from "./lab-batch";
import type { LabContext } from "./lab-context";

interface RateRow {
	lab: string;
	variant: string;
	by?: string;
	pass: number;
	graded: number;
	tries: number;
	sending: number;
	/** Under the bar, not graded or not sent: counts against it. */
	below: boolean;
}

export function taggedRates(
	context: LabContext,
	tag: string,
	by: string | undefined,
	barText: string | undefined,
): VerbAnswer {
	const bar = barText === undefined ? undefined : Number(barText);
	if (bar !== undefined && !(bar >= 0 && bar <= 1))
		return refused(
			context,
			"rates",
			`--bar takes a number from 0 to 1, not ${barText}`,
			[gbenchLine("rates", "--tag", tag, "--bar", "0.8")],
		);
	const labs = taggedLabs(context, tag, "rates");
	if (!Array.isArray(labs)) return labs;
	const flagged = bar !== undefined;
	const rows: RateRow[] = [];
	const lines: string[] = [];
	for (const lab of labs) {
		const variant = currentVariantOf(lab);
		const tries = context.records.tries
			.ofVariant(variant)
			.filter((each) => each.kind === "try");
		const sending = tries.filter((each) => each.status === "sending").length;
		const head = `${lab.name}  v:${variant}`;
		const tail = sending ? `  ${sending} sending` : "";
		const base = { lab: lab.name, variant, tries: tries.length, sending };
		const grades = context.records.grades
			.list({ variant, ...(by ? { by } : {}) })
			.filter((grade) => grade.target.kind === "try");
		const graders = [...new Set(grades.map((grade) => grade.by))];
		if (!tries.length || !graders.length) {
			rows.push({ ...base, pass: 0, graded: 0, below: flagged });
			lines.push(
				tries.length
					? `${head}  0 graded / ${tries.length} tries${tail}${flagged ? "  not graded" : ""}`
					: `${head}  not sent`,
			);
		}
		for (const grader of graders) {
			const held = grades.filter((grade) => grade.by === grader);
			const pass = held.filter((grade) => grade.ok).length;
			const below = flagged && pass / held.length < bar;
			rows.push({ ...base, by: grader, pass, graded: held.length, below });
			lines.push(
				`${head}  ${pass} pass / ${held.length} graded / ${tries.length} tries (by ${grader})${tail}${below ? "  below bar" : ""}`,
			);
		}
	}
	const firstBelow = rows.find((row) => row.below && row.graded > 0);
	return answerOf(
		context,
		"rates",
		[
			`counts only, each lab's current variant, all its rounds${bar === undefined ? "" : `; bar ${bar.toFixed(2)}`}`,
			...lines,
		].join("\n"),
		firstBelow
			? [gbenchLine("show", `v:${firstBelow.variant}`, "--answers")]
			: [],
		rows.some((row) => row.below) ? EXIT.failed : EXIT.done,
		{ tag, bar: bar ?? null, rows },
	);
}
