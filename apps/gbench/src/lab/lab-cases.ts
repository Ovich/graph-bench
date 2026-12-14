// `gbench lab --cases <file|->`, a line `<lab> <case>` each, and `gbench lab <lab> --case <name>`: the case that labs which
// exist are, for compare. It changes what is compared with what from now on, never what was judged. All or nothing.
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { few, plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { LabContext } from "./lab-context";

export const CASE_NAME = /^[\w.-]{1,60}$/;

export function casesNamed(context: LabContext, text: string): VerbAnswer {
	const { labs } = context.records;
	const named = new Map<string, string>();
	const wrong = text
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean)
		.flatMap((line) => {
			const [typed = "", of = "", ...more] = line.split(/\s+/);
			const lab = typed.replace(/^lab:/, "");
			const before = named.get(lab) ?? of;
			named.set(lab, of);
			if (!CASE_NAME.test(of) || more.length)
				return [
					`"${line}" is no <lab> <case>, a case of letters, digits, _ . -`,
				];
			if (!labs.get(lab)) return [`no lab ${lab}`];
			return before === of ? [] : [`${lab} is named twice: ${before}, ${of}`];
		});
	const why = [...wrong, ...Experiment.clashes(context, named)];
	if (why.length || named.size === 0)
		return refused(
			context,
			"lab",
			`${why.join("\n") || "no line <lab> <case> there"}\nno case was named`,
			["gbench lab --help"],
		);
	const read = readBefore(context, named);
	labs.setCases(named);
	return answerOf(context, {
		kind: "lab",
		address: "labs",
		text: [
			`${plural(named.size, "lab")} named: ${plural(new Set(named.values()).size, "case")}`,
			...read,
		].join("\n"),
		data: { cases: Object.fromEntries(named) },
		next: [
			context.records.experiments.current()
				? "gbench show '@exp'"
				: gbenchLine("show", `lab:${[...named.keys()][0]}`),
		],
		exit: EXIT.done,
	});
}

/** The comparisons that read some of these labs as another case. */
function readBefore(
	{ records }: LabContext,
	named: ReadonlyMap<string, string>,
): string[] {
	const { comparisons, experiments, variants } = records;
	const labOf = new Map(
		[...named.keys()].flatMap((lab) =>
			variants.ofLab(lab).map(({ name }) => [name, lab]),
		),
	);
	return experiments
		.list()
		.flatMap(({ id }) => comparisons.of(id))
		.flatMap(({ id }) => {
			const labs = new Set(
				comparisons.pairsOf(id).flatMap((pair) =>
					[pair.a, pair.b].flatMap(({ variant }) => {
						const lab = labOf.get(variant);
						return lab && named.get(lab) !== pair.case ? [lab] : [];
					}),
				),
			);
			return labs.size
				? [
						`compare:${id} read ${few([...labs])} as another case, and keeps its pairs`,
					]
				: [];
		});
}
