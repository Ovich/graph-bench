// What a comparison judges (node-replay §3 compare): each criterion read on its nodes, and a guardrail held on other nodes
// read apart (`<name>@guardrail`); and the pairs it judges them on: the same case, a sample of each version.
import type { NodesNamed, RubricCriterion } from "@graph-bench/contracts";
import type { ComparisonSetup, DrawnPair, SampleRecord } from "../records";

/** A criterion as one judging reads it: on these nodes, its state as a guardrail said or not. */
export interface Reading {
	key: string;
	criterion: RubricCriterion;
	nodes: NodesNamed;
	isGuardrail: boolean;
}

const sameNodes = (one: NodesNamed, other: NodesNamed): boolean =>
	one === "*" || other === "*"
		? one === other
		: one.length === other.length && one.every((each) => other.includes(each));

/** The readings of these criteria, in their order. */
export function readingsOf(criteria: readonly RubricCriterion[]): Reading[] {
	return criteria.flatMap((criterion) => {
		const { guardrail } = criterion;
		const own: Reading = {
			key: criterion.name,
			criterion,
			nodes: criterion.nodes,
			isGuardrail:
				guardrail !== undefined && sameNodes(guardrail, criterion.nodes),
		};
		return guardrail === undefined || own.isGuardrail
			? [own]
			: [
					own,
					{
						key: `${criterion.name}@guardrail`,
						criterion,
						nodes: guardrail,
						isGuardrail: true,
					},
				];
	});
}

/** The reader a question's outputs were read through; a comparison from before each question had its own names one for all. */
export const readerIn = (
	{ criteria, reader }: Pick<ComparisonSetup, "criteria" | "reader">,
	question: string,
): string | undefined =>
	criteria.find(({ name }) => name === question)?.reader ?? reader;

/** A sample's draw number, the `<k>` its id ends on. */
const drawOf = (sample: SampleRecord): number =>
	Number(sample.id.split("/").at(-1)) || 0;

const byCase = (samples: readonly SampleRecord[]) =>
	Map.groupBy(
		[...samples].sort(
			(one, other) =>
				drawOf(one) - drawOf(other) || one.id.localeCompare(other.id),
		),
		(sample) => sample.caseName,
	);

/**
 * The pairs judged: on each case both versions have, the k-th sample of one beside the k-th of the other. A version against
 * itself (a self-check) pairs its own samples two by two, so a case needs two.
 */
export function drawnPairs(
	a: readonly SampleRecord[],
	b: readonly SampleRecord[],
	isSelfCheck: boolean,
): DrawnPair[] {
	const pairs: [string, SampleRecord, SampleRecord][] = [];
	const firsts = byCase(a);
	if (isSelfCheck)
		for (const [of, held] of firsts)
			for (let k = 0; k + 1 < held.length; k += 2)
				pairs.push([of, held[k] as SampleRecord, held[k + 1] as SampleRecord]);
	else
		for (const [of, others] of byCase(b)) {
			const held = firsts.get(of) ?? [];
			for (let k = 0; k < Math.min(held.length, others.length); k++)
				pairs.push([of, held[k] as SampleRecord, others[k] as SampleRecord]);
		}
	return pairs
		.sort(([one], [other]) => one.localeCompare(other))
		.map(([of, first, second], at) => ({
			id: `p${at + 1}`,
			case: of,
			a: first.id,
			b: second.id,
		}));
}
