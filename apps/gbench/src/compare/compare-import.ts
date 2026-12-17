// `gbench compare <a> <b> --import <file|->`: verdicts judged outside the bench, a line each, become a finished comparison of
// its own kind. Its figures are worked out by the same functions as any; it never confirms a keep nor carries one alone.
import type { VerbAnswer } from "@graph-bench/contracts";
import { Experiment, type HeldVersion } from "../experiment";
import { Lab, type LabContext } from "../lab";
import { namedByText } from "../lib/named-by-text";
import { firstOf } from "../lib/plural";
import { refused as refusedAnswer } from "../lib/verb-answers";
import type { PairRecord } from "../records";
import { foundOnTargets } from "./compare-numbers";
import { commonCases } from "./compare-pairs";
import { numbersIn } from "./compare-reads";
import { comparisonAnswer } from "./compare-words";

/** The one criterion of an import of before that gives a pick alone. */
const IMPORTED_PICK = "the judge's pick";

/** A line's picks by criterion, every one a side or a tie; else none. */
function picksOf(said: unknown): PairRecord["criteria"] | undefined {
	if (!said || typeof said !== "object") return undefined;
	const entries = Object.entries(said as Record<string, unknown>);
	return entries.length &&
		entries.every(([, pick]) => ["a", "b", "tie"].includes(String(pick)))
		? Object.fromEntries(
				entries.map(([name, pick]) => [
					name,
					{ pick: pick as "a" | "b" | "tie" },
				]),
			)
		: undefined;
}

const HELP = "gbench compare --help";

export function importedComparison(
	context: LabContext,
	[typedA = "", typedB = ""]: string[],
	path: string,
	text: string,
): VerbAnswer {
	const refused = (why: string) =>
		refusedAnswer(context, "compare", `${why}; nothing was imported`, [HELP]);
	const experiment = context.records.experiments.current();
	if (!experiment) return refused("no open experiment");
	const [a, b] = [typedA, typedB].map((typed) =>
		Experiment.versionTyped(context, experiment, typed),
	);
	if (!a || !b || a.key === b.key)
		return refused(`--import takes two versions of exp:${experiment.id}`);
	const file = namedByText(path, text);
	const before = context.records.comparisons
		.of(experiment.id)
		.find((each) => each.setup.imported?.file === file);
	if (before) return refused(`this file is compare:${before.id} already`);
	const sides = { a, b };
	const wrong: string[] = [];
	const pairs = text
		.split("\n")
		.filter((line) => line.trim())
		.flatMap((line, at): Omit<PairRecord, "n" | "blindId">[] => {
			let said: Record<string, unknown> = {};
			try {
				said = JSON.parse(line);
			} catch {}
			const [one, other] = (["a", "b"] as const).map((side) =>
				sampleOf(context, sides[side], said[side]),
			);
			const picks = picksOf(said.criteria);
			const isPick =
				picks !== undefined || ["a", "b", "tie"].includes(String(said.pick));
			const isFirst = ["a", "b", undefined].includes(said.first as string);
			if (
				!one ||
				!other ||
				!isPick ||
				!isFirst ||
				typeof said.judge !== "string"
			) {
				wrong.push(
					`line ${at + 1}: ${!one ? `"a" is no sample of ${a.address}` : !other ? `"b" is no sample of ${b.address}` : 'it needs "criteria": {"<name>": a|b|tie} (or "pick": a|b|tie, of before), "judge", and "first" a|b when given'}`,
				);
				return [];
			}
			const grades = said.grades as PairRecord["grades"];
			return [
				{
					case: one.of,
					a: one.side,
					b: other.side,
					first: (said.first ?? "a") as "a" | "b",
					...(picks
						? { criteria: picks }
						: { better: said.pick as "a" | "b" | "tie" }),
					why: String(said.why ?? ""),
					...(grades ? { grades } : {}),
					judge: said.judge,
					blind: said.blind === true,
				} as Omit<PairRecord, "n" | "blindId"> & {
					judge: string;
					blind: boolean;
				},
			];
		});
	if (wrong.length || !pairs.length)
		return refused(firstOf(wrong.length ? wrong : ["no line"]).join("\n"));
	const held = pairs as (PairRecord & { judge: string; blind: boolean })[];
	// by criterion as the file names them; a file of before with a pick alone stands as one criterion, the judge's pick
	const criteria = Object.keys(
		held[0]?.criteria ?? held[0]?.grades?.a ?? { [IMPORTED_PICK]: 0 },
	);
	const setup = {
		kind: "imported" as const,
		criteria: criteria.map((name) => ({
			name,
			asks: "",
			grader: "pairwise" as const,
		})),
		// the cases both versions have, of which the file may judge fewer: "on 20 of 21 cases"
		casesShared: commonCases(a, b).length,
		failed: { a: 0, b: 0 },
		isShort: false,
		messagesLeftOut: 0,
		facts: {},
		files: [],
		imported: {
			file,
			judge: [...new Set(held.map((pair) => pair.judge))].join(", "),
			blind: held.every((pair) => pair.blind),
		},
	};
	const { comparisons } = context.records;
	const record = held.map(({ judge: _, blind: __, ...pair }, at) => ({
		...pair,
		n: at + 1,
		blindId: `i-${at + 1}`,
	}));
	const id = comparisons.add(
		{ experiment: experiment.id, a: a.key, b: b.key },
		record,
		() => setup,
	);
	const targets = Experiment.targetsOf(context, experiment.id, a.key);
	const numbers = numbersIn({ setup }, record, targets);
	comparisons.pick(id, [], {
		isEnded: true,
		...(numbers
			? {
					setup: {
						...setup,
						found: foundOnTargets("imported", numbers, targets),
						evidence: numbers.evidence,
						evidenceLine: numbers.evidenceLine,
					},
				}
			: {}),
	});
	const made = comparisons.get(id);
	return made
		? { ...comparisonAnswer(context, made), acted: true }
		: refused(`compare:${id} was not kept`);
}

/** A sample of the version, `v:<variant>/t:<n>`, that answered: its case and its text. */
function sampleOf(context: LabContext, version: HeldVersion, typed: unknown) {
	const [, variant = "", n] = /^v:([^/]+)\/t:(\d+)$/.exec(String(typed)) ?? [];
	const held = version.variants.find(({ name }) => name === variant);
	const sample = context.records.tries
		.ofVariant(variant)
		.find((each) => each.kind === "try" && each.n === Number(n));
	if (!held || sample?.status !== "answered") return undefined;
	const of = version.caseOfLab.get(held.lab) ?? held.lab;
	return {
		of,
		side: { variant, n: Number(n), text: Lab.replyText(sample) },
	};
}
