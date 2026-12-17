// A version's answers drawn again (the compare spec §3, "Fresh answers"): the line that does it and its price. A version
// kept because its answers won carries their luck into every later comparison, until it has others.
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import type { ExperimentRecord } from "../records";
import { BASELINE_TRIES } from "./consts";
import type { ExperimentContext } from "./experiment-rounds";
import { type HeldVersion, requestOf } from "./experiment-versions";

/** Answers a case, as a comparison takes by default. */
const TRIES = 3;

export function drawOf(
	context: ExperimentContext,
	version: HeldVersion,
): { line: string; dollars: number } {
	const { tries, labs } = context.records;
	const requests = [...version.cases.values()];
	// a tag that holds every case, the one with the fewest labs: each lab of it that has the version sends it
	const [tagged] = (labs.get(requests[0]?.lab ?? "")?.tags ?? [])
		.map((tag) => ({ tag, held: labs.tagged(tag).map(({ name }) => name) }))
		.filter(({ held }) => requests.every(({ lab }) => held.includes(lab)))
		.sort((one, other) => one.held.length - other.held.length);
	// none holds them all: the version alone sends every lab that has it, never one case
	const sent = tagged
		? tagged.held.map((lab) => ({ lab, name: requestOf(version, lab) }))
		: [...version.caseOfLab.keys()].map((lab) => ({
				lab,
				name: requestOf(version, lab),
			}));
	const names = sent.flatMap(({ name }) => name ?? []);
	const costs = names
		.flatMap((name) => tries.ofVariant(name))
		.flatMap((each) => (each.kind === "try" ? (each.cost ?? []) : []));
	const mean = costs.reduce((sum, cost) => sum + cost, 0) / (costs.length || 1);
	return {
		line: gbenchLine(
			"resend",
			...(tagged ? ["--tag", tagged.tag] : []),
			"--version",
			version.address,
			"--n",
			`${TRIES}`,
		),
		dollars: mean * TRIES * names.length,
	};
}

/** The line that draws the baseline under the experiment: its cases' current requests, a tag's or one lab's. */
export function drawLine(cases: string): string {
	const tag = /^tag:(.+)$/.exec(cases)?.[1];
	return tag
		? gbenchLine(
				...["resend", "--tag", tag, "--n", `${BASELINE_TRIES}`, "--missing"],
			)
		: gbenchLine("resend", cases, "--n", `${BASELINE_TRIES}`);
}

/** The line that sends the original under the experiment: the draw of its own cases, never another tag's. */
export function firstDraw(experiment: ExperimentRecord): string {
	const cases = experiment.mandate.baseline ?? experiment.mandate.cases?.of;
	return cases ? drawLine(cases) : "gbench show '@exp'";
}

/** A verdict takes as many answers a case, on most cases. */
export const ANSWERS_LEAST = 2;

/** The draws of the versions that lack answers for a verdict, what is spent left out. */
export const drawsOf = (
	context: ExperimentContext,
	versions: readonly HeldVersion[],
	spent: ReadonlySet<string> = new Set(),
): ReturnType<typeof drawOf>[] =>
	versions
		.filter(({ cases }) => {
			const lacking = [...cases.values()].filter(
				({ name }) =>
					context.records.tries
						.ofVariant(name)
						.filter(
							(each) =>
								each.kind === "try" &&
								each.status === "answered" &&
								!spent.has(`v:${name}/t:${each.n}`),
						).length < ANSWERS_LEAST,
			);
			return lacking.length * 2 >= cases.size;
		})
		.map((version) => drawOf(context, version));
